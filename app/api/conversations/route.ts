import { hasValidSession } from "@/lib/auth/server";
import { listConversations } from "@/lib/conversations/store";
import { jsonError } from "@/lib/http/response";

export async function GET(): Promise<Response> {
  if (!(await hasValidSession())) {
    return jsonError("未登录。", 401);
  }

  const conversations = await listConversations();
  return Response.json({
    conversations,
  });
}
