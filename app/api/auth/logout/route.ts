import { clearSessionCookie } from "@/lib/auth/server";

export async function POST(): Promise<Response> {
  await clearSessionCookie();
  return Response.json({
    ok: true,
  });
}
