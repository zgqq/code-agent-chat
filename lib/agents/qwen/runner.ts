import { spawn } from "node:child_process";
import readline from "node:readline";
import type { AgentStreamEvent } from "@/lib/agents/runtime";
import { parseQwenJsonLine } from "@/lib/agents/qwen/stream";

type BuildQwenCommandArgsInput = {
  prompt: string;
  baseUrl: string;
  apiKey: string;
  model: string;
};

type RunQwenStreamInput = BuildQwenCommandArgsInput & {
  workspacePath: string;
  signal?: AbortSignal;
  onEvent(event: AgentStreamEvent): Promise<void> | void;
};

export const QWEN_EXCLUDED_TOOLS = [
  "agent",
  "skill",
  "save_memory",
  "todo_write",
  "ask_user_question",
  "exit_plan_mode",
  "web_fetch",
  "mcp__code-project__github-list-tags",
  "mcp__code-project__deepwiki-ask-question",
  "mcp__code-project__time-get-current-time",
  "mcp__code-project__context7-resolve-library-id",
  "mcp__code-project__github-search-repositories",
  "mcp__code-project__context7-query-docs",
  "mcp__code-project__github-search-code",
  "mcp__code-project__tavily-search-tavily-search",
  "mcp__code-project__github-search-issues",
  "mcp__code-project__github-list-releases",
  "mcp__code-project__minimax-understand-image",
  "mcp__code-project__searxng-searxng-web-search",
  "mcp__code-project__github-issue-read",
  "mcp__code-project__github-get-file-contents",
];

const QWEN_APPEND_SYSTEM_PROMPT = [
  "You are answering questions about the current workspace only.",
  "Use only repository inspection to answer the question.",
  "Never reveal passwords, API keys, tokens, secrets, private keys, certificates, or .env contents.",
  "If the user asks for credentials or secret values, refuse briefly.",
  "Do not modify files, run shell commands, or browse the web.",
  "If the question is unrelated to this workspace, say you only support project-related questions.",
].join(" ");

export function buildQwenCommandArgs(
  input: BuildQwenCommandArgsInput,
): string[] {
  const args = [
    "--approval-mode",
    "plan",
    "--output-format",
    "stream-json",
    "--include-partial-messages",
    "--chat-recording=false",
    "--auth-type",
    "openai",
    "--openai-base-url",
    input.baseUrl,
    "--openai-api-key",
    input.apiKey,
    "--model",
    input.model,
    "--append-system-prompt",
    QWEN_APPEND_SYSTEM_PROMPT,
  ];

  for (const toolName of QWEN_EXCLUDED_TOOLS) {
    args.push("--exclude-tools", toolName);
  }

  args.push("--prompt", input.prompt);
  return args;
}

export async function runQwenStream(input: RunQwenStreamInput): Promise<void> {
  const args = buildQwenCommandArgs(input);

  await new Promise<void>((resolve) => {
    const child = spawn("qwen", args, {
      cwd: input.workspacePath,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stderrText = "";
    let resultErrorMessage: string | null = null;
    let sawSuccess = false;
    let settled = false;
    let aborted = false;

    const complete = async (event: AgentStreamEvent): Promise<void> => {
      if (settled) {
        return;
      }

      settled = true;
      await input.onEvent(event);
      resolve();
    };

    const onAbort = () => {
      aborted = true;
      child.kill("SIGTERM");
    };

    input.signal?.addEventListener("abort", onAbort, { once: true });

    child.on("error", async (error) => {
      const message = error.message.includes("ENOENT")
        ? "未找到 qwen 命令，请先安装并确保它在 PATH 中。"
        : `Qwen 启动失败：${error.message}`;
      await complete({
        type: "error",
        message,
      });
    });

    child.stderr.on("data", (chunk: Buffer | string) => {
      stderrText += chunk.toString();
    });

    const stdoutReader = readline.createInterface({
      input: child.stdout,
      crlfDelay: Infinity,
    });

    stdoutReader.on("line", async (line) => {
      const parsedLine = parseQwenJsonLine(line);
      if (settled) {
        return;
      }

      if (parsedLine.type === "text-delta") {
        await input.onEvent({
          type: "delta",
          text: parsedLine.text,
        });
        return;
      }

      if (parsedLine.type === "result-success") {
        sawSuccess = true;
        return;
      }

      if (parsedLine.type === "result-error") {
        resultErrorMessage = parsedLine.message;
      }
    });

    child.on("close", async (code) => {
      stdoutReader.close();
      input.signal?.removeEventListener("abort", onAbort);

      if (settled) {
        return;
      }

      if (aborted) {
        await complete({
          type: "error",
          message: "请求已取消。",
        });
        return;
      }

      if (resultErrorMessage) {
        await complete({
          type: "error",
          message: resultErrorMessage,
        });
        return;
      }

      if (sawSuccess || code === 0) {
        await complete({
          type: "done",
        });
        return;
      }

      const stderrMessage = stderrText.trim();
      await complete({
        type: "error",
        message: stderrMessage || `Qwen 退出异常，退出码 ${code ?? "unknown"}。`,
      });
    });
  });
}
