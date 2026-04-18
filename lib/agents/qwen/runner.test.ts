import { buildQwenCommandArgs, QWEN_EXCLUDED_TOOLS } from "@/lib/agents/qwen/runner";

describe("Qwen runner", () => {
  it("builds a read-only project chat command", () => {
    const args = buildQwenCommandArgs({
      prompt: "解释一下这个项目的目录结构",
      baseUrl: "https://example.com/v1",
      apiKey: "test-key",
      model: "glm-5",
    });

    expect(args).toContain("--approval-mode");
    expect(args).toContain("plan");
    expect(args).toContain("--chat-recording=false");
    expect(args).toContain("--auth-type");
    expect(args).toContain("openai");
    expect(args).toContain("--openai-base-url");
    expect(args).toContain("https://example.com/v1");
    expect(args).toContain("--openai-api-key");
    expect(args).toContain("test-key");
    expect(args).toContain("--model");
    expect(args).toContain("glm-5");
    expect(args).toContain("--output-format");
    expect(args).toContain("stream-json");
    expect(args).toContain("--include-partial-messages");
    expect(args).toContain("--append-system-prompt");
    expect(args.at(-1)).toBe("解释一下这个项目的目录结构");
  });

  it("excludes non-project tools from the Qwen workspace", () => {
    const args = buildQwenCommandArgs({
      prompt: "hello",
      baseUrl: "https://example.com/v1",
      apiKey: "test-key",
      model: "glm-5",
    });

    const excludedTools = args.flatMap((value, index) =>
      value === "--exclude-tools" ? [args[index + 1]] : [],
    );

    expect(excludedTools).toEqual(QWEN_EXCLUDED_TOOLS);
    expect(excludedTools).not.toContain("read_file");
    expect(excludedTools).not.toContain("grep_search");
  });
});
