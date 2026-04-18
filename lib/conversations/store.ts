import { randomUUID } from "node:crypto";
import { asc, desc, eq } from "drizzle-orm";
import {
  type AgentKind,
  DEFAULT_AGENT_KIND,
} from "@/lib/agents/types";
import { getDatabase } from "@/lib/db/client";
import { ensureDatabaseReady } from "@/lib/db/init";
import {
  conversations,
  messages,
  type ConversationRow,
  type MessageRow,
} from "@/lib/db/schema";

export type ConversationSummary = Pick<
  ConversationRow,
  "id" | "title" | "agentKind" | "createdAt" | "updatedAt"
>;

export type MessageRole = MessageRow["role"];
export type MessageStatus = MessageRow["status"];

type CreateConversationInput = {
  title: string;
  agentKind?: AgentKind;
};

type CreateMessageInput = {
  conversationId: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  errorMessage?: string | null;
};

type UpdateMessageInput = {
  messageId: string;
  content: string;
  status: MessageStatus;
  errorMessage?: string | null;
};

export async function listConversations(): Promise<ConversationSummary[]> {
  await ensureDatabaseReady();
  return getDatabase().select().from(conversations).orderBy(
    desc(conversations.updatedAt),
  );
}

export async function getConversationMessages(
  conversationId: string,
): Promise<MessageRow[]> {
  await ensureDatabaseReady();
  return getDatabase().select().from(messages).where(
    eq(messages.conversationId, conversationId),
  ).orderBy(asc(messages.createdAt));
}

export async function getConversation(
  conversationId: string,
): Promise<ConversationRow | null> {
  await ensureDatabaseReady();

  const conversation = getDatabase().query.conversations.findFirst({
    where: eq(conversations.id, conversationId),
  }).sync();

  return conversation ?? null;
}

export async function createConversation(
  input: CreateConversationInput,
): Promise<ConversationSummary> {
  await ensureDatabaseReady();

  const now = Date.now();
  const conversation = {
    id: randomUUID(),
    title: sanitizeConversationTitle(input.title),
    agentKind: input.agentKind ?? DEFAULT_AGENT_KIND,
    createdAt: now,
    updatedAt: now,
  } satisfies ConversationSummary;

  getDatabase().insert(conversations).values(conversation).run();
  return conversation;
}

export async function createMessage(
  input: CreateMessageInput,
): Promise<MessageRow> {
  await ensureDatabaseReady();

  const now = Date.now();
  const nextMessage = {
    id: randomUUID(),
    conversationId: input.conversationId,
    role: input.role,
    content: input.content,
    status: input.status,
    errorMessage: input.errorMessage ?? null,
    createdAt: now,
    updatedAt: now,
  } satisfies MessageRow;

  const database = getDatabase();
  database.insert(messages).values(nextMessage).run();
  database
    .update(conversations)
    .set({ updatedAt: now })
    .where(eq(conversations.id, input.conversationId))
    .run();

  return nextMessage;
}

export async function updateMessage(
  input: UpdateMessageInput,
): Promise<void> {
  await ensureDatabaseReady();

  const now = Date.now();
  const database = getDatabase();
  const existingMessage = database.query.messages.findFirst({
    where: eq(messages.id, input.messageId),
  }).sync();

  if (!existingMessage) {
    throw new Error("消息不存在。");
  }

  database
    .update(messages)
    .set({
      content: input.content,
      status: input.status,
      errorMessage: input.errorMessage ?? null,
      updatedAt: now,
    })
    .where(eq(messages.id, input.messageId))
    .run();

  database
    .update(conversations)
    .set({ updatedAt: now })
    .where(eq(conversations.id, existingMessage.conversationId))
    .run();
}

function sanitizeConversationTitle(title: string): string {
  const trimmedTitle = title.trim().replace(/\s+/g, " ");
  if (trimmedTitle.length <= 40) {
    return trimmedTitle;
  }

  return `${trimmedTitle.slice(0, 40)}...`;
}
