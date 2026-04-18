import { statSync } from "node:fs";
import path from "node:path";
import { eq } from "drizzle-orm";
import { z } from "zod";
import {
  AGENT_LABELS,
  AVAILABLE_AGENTS,
  DEFAULT_AGENT_KIND,
  type AgentKind,
} from "@/lib/agents/types";
import {
  getPasswordFingerprint,
  hashPassword,
  verifyPassword,
} from "@/lib/auth/password";
import { getDatabase } from "@/lib/db/client";
import { ensureDatabaseReady } from "@/lib/db/init";
import { appSettings, type AppSettingsRow } from "@/lib/db/schema";

const settingsUpdateSchema = z.object({
  agentKind: z.enum(AVAILABLE_AGENTS).default(DEFAULT_AGENT_KIND),
  baseUrl: z.string().trim().url("Base URL 格式不正确。"),
  model: z.string().trim().min(1, "Model 不能为空。"),
  workspacePath: z.string().trim().min(1, "工作区路径不能为空。"),
  apiKey: z.string().trim().optional(),
  clearApiKey: z.boolean().optional().default(false),
});

const passwordUpdateSchema = z.object({
  currentPassword: z.string().min(1, "当前密码不能为空。"),
  newPassword: z.string().min(6, "新密码至少 6 位。"),
});

export type SettingsDisplay = {
  agentKind: AgentKind;
  agentLabel: string;
  availableAgents: readonly AgentKind[];
  baseUrl: string;
  model: string;
  workspacePath: string;
  hasApiKey: boolean;
  apiKeyPreview: string | null;
};

export type RuntimeSettings = {
  agentKind: AgentKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  workspacePath: string;
};

type SettingsUpdateInput = z.input<typeof settingsUpdateSchema>;

type PasswordUpdateInput = z.input<typeof passwordUpdateSchema>;

export async function getSettingsForDisplay(): Promise<SettingsDisplay> {
  const settings = await getSettingsRow();
  return toSettingsDisplay(settings);
}

export async function getRuntimeSettings(): Promise<RuntimeSettings> {
  const settings = await getSettingsRow();
  const workspacePath = validateWorkspacePath(settings.workspacePath);

  if (!settings.baseUrl || !settings.model || !settings.apiKey) {
    throw new Error("请先在设置页填写完整的 Base URL、API Key 和 Model。");
  }

  return {
    agentKind: settings.agentKind as AgentKind,
    baseUrl: settings.baseUrl,
    apiKey: settings.apiKey,
    model: settings.model,
    workspacePath,
  };
}

export async function updateSettings(
  input: SettingsUpdateInput,
): Promise<SettingsDisplay> {
  await ensureDatabaseReady();

  const parsedInput = settingsUpdateSchema.parse(input);
  const currentSettings = await getSettingsRow();
  const database = getDatabase();
  const nextApiKey = parsedInput.clearApiKey
    ? ""
    : parsedInput.apiKey && parsedInput.apiKey.length > 0
      ? parsedInput.apiKey
      : currentSettings.apiKey;
  const nextWorkspacePath = validateWorkspacePath(parsedInput.workspacePath);

  database
    .update(appSettings)
    .set({
      agentKind: parsedInput.agentKind,
      baseUrl: parsedInput.baseUrl,
      apiKey: nextApiKey,
      model: parsedInput.model,
      workspacePath: nextWorkspacePath,
      updatedAt: Date.now(),
    })
    .where(eq(appSettings.id, currentSettings.id))
    .run();

  return getSettingsForDisplay();
}

export async function verifyLoginPassword(password: string): Promise<boolean> {
  const settings = await getSettingsRow();
  return verifyPassword(password, settings.passwordHash);
}

export async function changePassword(
  input: PasswordUpdateInput,
): Promise<void> {
  await ensureDatabaseReady();

  const parsedInput = passwordUpdateSchema.parse(input);
  const settings = await getSettingsRow();

  if (!verifyPassword(parsedInput.currentPassword, settings.passwordHash)) {
    throw new Error("当前密码不正确。");
  }

  getDatabase()
    .update(appSettings)
    .set({
      passwordHash: hashPassword(parsedInput.newPassword),
      updatedAt: Date.now(),
    })
    .where(eq(appSettings.id, settings.id))
    .run();
}

export async function getSessionPasswordFingerprint(): Promise<string> {
  const settings = await getSettingsRow();
  return getPasswordFingerprint(settings.passwordHash);
}

async function getSettingsRow(): Promise<AppSettingsRow> {
  await ensureDatabaseReady();
  const settings = getDatabase().query.appSettings.findFirst({
    where: eq(appSettings.id, 1),
  }).sync();

  if (!settings) {
    throw new Error("应用设置初始化失败。");
  }

  return settings;
}

function toSettingsDisplay(settings: AppSettingsRow): SettingsDisplay {
  return {
    agentKind: settings.agentKind as AgentKind,
    agentLabel: AGENT_LABELS[settings.agentKind as AgentKind],
    availableAgents: AVAILABLE_AGENTS,
    baseUrl: settings.baseUrl,
    model: settings.model,
    workspacePath: settings.workspacePath,
    hasApiKey: settings.apiKey.length > 0,
    apiKeyPreview: maskSecret(settings.apiKey),
  };
}

function maskSecret(value: string): string | null {
  if (!value) {
    return null;
  }

  if (value.length <= 8) {
    return "********";
  }

  return `${value.slice(0, 4)}...${value.slice(-4)}`;
}

function validateWorkspacePath(workspacePath: string): string {
  const resolvedPath = path.resolve(workspacePath);
  const stats = statSync(resolvedPath, { throwIfNoEntry: false });

  if (!stats || !stats.isDirectory()) {
    throw new Error("工作区路径不存在或不是目录。");
  }

  return resolvedPath;
}
