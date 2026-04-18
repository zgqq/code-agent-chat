import { z } from "zod";
import { changePassword } from "@/lib/settings/store";
import { hasValidSession, writeSessionCookie } from "@/lib/auth/server";
import { asErrorMessage, jsonError } from "@/lib/http/response";

const passwordSchema = z.object({
  currentPassword: z.string().min(1, "当前密码不能为空。"),
  newPassword: z.string().min(6, "新密码至少 6 位。"),
});

export async function POST(request: Request): Promise<Response> {
  if (!(await hasValidSession())) {
    return jsonError("未登录。", 401);
  }

  try {
    const body = passwordSchema.parse(await request.json());
    await changePassword(body);
    await writeSessionCookie();

    return Response.json({
      ok: true,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonError(error.issues[0]?.message ?? "密码参数无效。");
    }

    return jsonError(asErrorMessage(error));
  }
}
