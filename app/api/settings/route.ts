import { z } from "zod";
import { AVAILABLE_AGENTS } from "@/lib/agents/types";
import { hasValidSession } from "@/lib/auth/server";
import { asErrorMessage, jsonError } from "@/lib/http/response";
import { getSettingsForDisplay, updateSettings } from "@/lib/settings/store";

const settingsSchema = z.object({
  agentKind: z.enum(AVAILABLE_AGENTS).optional(),
  baseUrl: z.string(),
  apiKey: z.string().optional(),
  clearApiKey: z.boolean().optional(),
  model: z.string(),
  workspacePath: z.string(),
});

export async function GET(): Promise<Response> {
  if (!(await hasValidSession())) {
    return jsonError("未登录。", 401);
  }

  const settings = await getSettingsForDisplay();
  return Response.json({
    settings,
  });
}

export async function PUT(request: Request): Promise<Response> {
  if (!(await hasValidSession())) {
    return jsonError("未登录。", 401);
  }

  try {
    const body = settingsSchema.parse(await request.json());
    const settings = await updateSettings(body);

    return Response.json({
      settings,
    });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return jsonError(error.issues[0]?.message ?? "设置参数无效。");
    }

    return jsonError(asErrorMessage(error));
  }
}
