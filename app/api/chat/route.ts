import { z } from "zod";
import { type ChatMessageDto, type ConversationSummaryDto, type SseChatEvent } from "@/lib/api/types";
import { runAgentStream } from "@/lib/agents/runtime";
import { hasValidSession } from "@/lib/auth/server";
import { assessPromptSafety, createStreamingSecretRedactor } from "@/lib/chat/security";
import {
  createConversation,
  createMessage,
  getConversation,
  updateMessage,
} from "@/lib/conversations/store";
import { jsonError } from "@/lib/http/response";
import { encodeSseEvent, SSE_HEADERS } from "@/lib/http/sse";
import { getRuntimeSettings, getSettingsForDisplay } from "@/lib/settings/store";

export const runtime = "nodejs";

const chatRequestSchema = z.object({
  conversationId: z.string().uuid().optional(),
  message: z.string().trim().min(1, "消息不能为空。").max(10_000, "消息过长。"),
});

const DRAFT_PERSIST_INTERVAL_MS = 300;
const DRAFT_PERSIST_MIN_DELTA = 120;

export async function POST(request: Request): Promise<Response> {
  if (!(await hasValidSession())) {
    return jsonError("未登录。", 401);
  }

  let body: z.infer<typeof chatRequestSchema>;
  try {
    body = chatRequestSchema.parse(await request.json());
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonError(error.issues[0]?.message ?? "消息参数无效。");
    }

    return jsonError("消息参数无效。");
  }

  const displaySettings = await getSettingsForDisplay();
  const existingConversation = body.conversationId
    ? await getConversation(body.conversationId)
    : null;

  if (body.conversationId && !existingConversation) {
    return jsonError("会话不存在。", 404);
  }

  const conversation = existingConversation ?? await createConversation({
    title: body.message,
    agentKind: displaySettings.agentKind,
  });

  const userMessage = await createMessage({
    conversationId: conversation.id,
    role: "user",
    content: body.message,
    status: "completed",
  });

  const assistantMessage = await createMessage({
    conversationId: conversation.id,
    role: "assistant",
    content: "",
    status: "streaming",
  });

  const stream = createChatEventStream({
    request,
    conversation,
    userMessage,
    assistantMessage,
    createdConversation: existingConversation ? null : conversation,
  });

  return new Response(stream, {
    headers: SSE_HEADERS,
  });
}

function createChatEventStream(input: {
  request: Request;
  conversation: ConversationSummaryDto;
  userMessage: ChatMessageDto;
  assistantMessage: ChatMessageDto;
  createdConversation: ConversationSummaryDto | null;
}): ReadableStream<Uint8Array> {
  const abortController = new AbortController();
  input.request.signal.addEventListener("abort", () => abortController.abort(), {
    once: true,
  });

  return new ReadableStream<Uint8Array>({
    start(controller) {
      void streamChatResponse({
        ...input,
        signal: abortController.signal,
        controller,
      });
    },
    cancel() {
      abortController.abort();
    },
  });
}

async function streamChatResponse(input: {
  conversation: ConversationSummaryDto;
  userMessage: ChatMessageDto;
  assistantMessage: ChatMessageDto;
  createdConversation: ConversationSummaryDto | null;
  signal: AbortSignal;
  controller: ReadableStreamDefaultController<Uint8Array>;
}): Promise<void> {
  const sendEvent = (payload: SseChatEvent) => {
    input.controller.enqueue(encodeSseEvent(payload.type, payload));
  };

  let assistantContent = "";
  let persistedContent = "";
  let lastPersistAt = 0;
  const redactor = createStreamingSecretRedactor();

  const persistDraft = async (status: "streaming" | "completed" | "error", force = false, errorMessage?: string | null) => {
    const contentDelta = assistantContent.length - persistedContent.length;
    const now = Date.now();
    const shouldPersist = force ||
      contentDelta >= DRAFT_PERSIST_MIN_DELTA ||
      now - lastPersistAt >= DRAFT_PERSIST_INTERVAL_MS;

    if (!shouldPersist && status === "streaming") {
      return;
    }

    await updateMessage({
      messageId: input.assistantMessage.id,
      content: assistantContent,
      status,
      errorMessage: errorMessage ?? null,
    });
    persistedContent = assistantContent;
    lastPersistAt = now;
  };

  const finishWithMessage = async (
    status: "completed" | "error",
    errorMessage?: string | null,
  ) => {
    const finalMessage = {
      ...input.assistantMessage,
      content: assistantContent,
      status,
      errorMessage: errorMessage ?? null,
      updatedAt: Date.now(),
    } satisfies ChatMessageDto;

    await updateMessage({
      messageId: input.assistantMessage.id,
      content: assistantContent,
      status,
      errorMessage: errorMessage ?? null,
    });

    if (status === "completed") {
      sendEvent({
        type: "assistant_done",
        conversationId: input.conversation.id,
        message: finalMessage,
      });
    } else {
      sendEvent({
        type: "assistant_error",
        conversationId: input.conversation.id,
        message: finalMessage,
      });
    }

    input.controller.close();
  };

  try {
    if (input.createdConversation) {
      sendEvent({
        type: "conversation_created",
        conversation: input.createdConversation,
      });
    }

    sendEvent({
      type: "assistant_started",
      conversationId: input.conversation.id,
      message: input.assistantMessage,
    });

    const promptSafety = assessPromptSafety(input.userMessage.content);
    if (promptSafety.blocked) {
      assistantContent = promptSafety.reason;
      sendEvent({
        type: "assistant_delta",
        conversationId: input.conversation.id,
        messageId: input.assistantMessage.id,
        text: assistantContent,
      });
      await finishWithMessage("completed");
      return;
    }

    const runtimeSettings = await getRuntimeSettings();
    await runAgentStream({
      ...runtimeSettings,
      agentKind: input.conversation.agentKind,
      prompt: input.userMessage.content,
      signal: input.signal,
      onEvent: async (event) => {
        if (event.type === "delta") {
          const safeChunk = redactor.push(event.text);
          if (!safeChunk) {
            return;
          }

          assistantContent += safeChunk;
          sendEvent({
            type: "assistant_delta",
            conversationId: input.conversation.id,
            messageId: input.assistantMessage.id,
            text: safeChunk,
          });
          await persistDraft("streaming");
          return;
        }

        if (event.type === "done") {
          const finalChunk = redactor.flush();
          if (finalChunk) {
            assistantContent += finalChunk;
            sendEvent({
              type: "assistant_delta",
              conversationId: input.conversation.id,
              messageId: input.assistantMessage.id,
              text: finalChunk,
            });
          }

          await finishWithMessage("completed");
          return;
        }

        const finalChunk = redactor.flush();
        if (finalChunk) {
          assistantContent += finalChunk;
          sendEvent({
            type: "assistant_delta",
            conversationId: input.conversation.id,
            messageId: input.assistantMessage.id,
            text: finalChunk,
          });
        }

        await finishWithMessage("error", event.message);
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "聊天请求失败。";
    await finishWithMessage("error", message);
  }
}
