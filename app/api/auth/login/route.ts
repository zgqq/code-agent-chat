import { z } from "zod";
import { verifyLoginPassword } from "@/lib/settings/store";
import { jsonError } from "@/lib/http/response";
import { writeSessionCookie } from "@/lib/auth/server";

const loginSchema = z.object({
  password: z.string().min(1, "密码不能为空。"),
});

export async function POST(request: Request): Promise<Response> {
  try {
    const body = loginSchema.parse(await request.json());
    const isValid = await verifyLoginPassword(body.password);

    if (!isValid) {
      return jsonError("密码错误。", 401);
    }

    await writeSessionCookie();
    return Response.json({
      ok: true,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonError(error.issues[0]?.message ?? "登录参数无效。");
    }

    return jsonError("登录失败。", 500);
  }
}
