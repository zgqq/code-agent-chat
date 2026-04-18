import type { AgentKind } from "@/lib/agents/types";
import type { ConversationSummary, MessageRole, MessageStatus } from "@/lib/conversations/store";
import type { SettingsDisplay } from "@/lib/settings/store";

export type AppSettingsDto = SettingsDisplay;

export type ConversationSummaryDto = ConversationSummary;

export type ChatMessageDto = {
  id: string;
  conversationId: string;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  errorMessage: string | null;
  createdAt: number;
  updatedAt: number;
};

export type ChatRequestDto = {
  conversationId?: string;
  message: string;
};

export type SseChatEvent =
  | {
      type: "conversation_created";
      conversation: ConversationSummaryDto;
    }
  | {
      type: "assistant_started";
      conversationId: string;
      message: ChatMessageDto;
    }
  | {
      type: "assistant_delta";
      conversationId: string;
      messageId: string;
      text: string;
    }
  | {
      type: "assistant_done";
      conversationId: string;
      message: ChatMessageDto;
    }
  | {
      type: "assistant_error";
      conversationId: string;
      message: ChatMessageDto;
    };

export type AgentOptionDto = {
  kind: AgentKind;
  label: string;
};
