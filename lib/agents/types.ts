export const AVAILABLE_AGENTS = ["qwen"] as const;

export type AgentKind = (typeof AVAILABLE_AGENTS)[number];

export const DEFAULT_AGENT_KIND: AgentKind = "qwen";

export const AGENT_LABELS: Record<AgentKind, string> = {
  qwen: "Qwen",
};
