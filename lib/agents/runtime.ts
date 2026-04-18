import { type AgentKind } from "@/lib/agents/types";
import { runQwenStream } from "@/lib/agents/qwen/runner";

export type AgentRuntimeConfig = {
  agentKind: AgentKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  workspacePath: string;
};

export type AgentStreamEvent =
  | {
      type: "delta";
      text: string;
    }
  | {
      type: "done";
    }
  | {
      type: "error";
      message: string;
    };

type RunAgentStreamInput = AgentRuntimeConfig & {
  prompt: string;
  signal?: AbortSignal;
  onEvent(event: AgentStreamEvent): Promise<void> | void;
};

export async function runAgentStream(
  input: RunAgentStreamInput,
): Promise<void> {
  switch (input.agentKind) {
    case "qwen":
      await runQwenStream(input);
      return;
    default:
      return assertNever(input.agentKind);
  }
}

function assertNever(value: never): never {
  throw new Error(`Unsupported agent kind: ${value}`);
}
