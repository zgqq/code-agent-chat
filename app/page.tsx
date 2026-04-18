import { ChatApp } from "@/components/chat-app";
import { requirePageSession } from "@/lib/auth/server";
import { getConversationMessages, listConversations } from "@/lib/conversations/store";
import { getSettingsForDisplay } from "@/lib/settings/store";

export default async function Home() {
  await requirePageSession();

  const settings = await getSettingsForDisplay();
  const conversations = await listConversations();
  const initialConversation = conversations[0] ?? null;
  const initialMessages = initialConversation
    ? await getConversationMessages(initialConversation.id)
    : [];

  return (
    <ChatApp
      initialConversations={conversations}
      initialConversationId={initialConversation?.id ?? null}
      initialMessages={initialMessages}
      initialSettings={settings}
    />
  );
}
