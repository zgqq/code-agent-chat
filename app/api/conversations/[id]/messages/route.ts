import { hasValidSession } from "@/lib/auth/server";
import { getConversation, getConversationMessages } from "@/lib/conversations/store";
import { jsonError } from "@/lib/http/response";

type RouteContext = {
  params: Promise<{
    id: string;
  }>;
};

export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<Response> {
  if (!(await hasValidSession())) {
    return jsonError("未登录。", 401);
  }

  const { id } = await context.params;
  const conversation = await getConversation(id);

  if (!conversation) {
    return jsonError("会话不存在。", 404);
  }

  const messages = await getConversationMessages(id);
  return Response.json({
    conversation,
    messages,
  });
}
