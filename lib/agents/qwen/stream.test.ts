import { parseQwenJsonLine } from "@/lib/agents/qwen/stream";

describe("Qwen stream parsing", () => {
  it("extracts text deltas from stream events", () => {
    expect(
      parseQwenJsonLine(
        JSON.stringify({
          type: "stream_event",
          event: {
            type: "content_block_delta",
            delta: {
              type: "text_delta",
              text: "hello",
            },
          },
        }),
      ),
    ).toEqual({
      type: "text-delta",
      text: "hello",
    });
  });

  it("ignores non-text stream events", () => {
    expect(
      parseQwenJsonLine(
        JSON.stringify({
          type: "stream_event",
          event: {
            type: "content_block_delta",
            delta: {
              type: "thinking_delta",
              thinking: "hidden",
            },
          },
        }),
      ),
    ).toEqual({
      type: "ignore",
    });
  });

  it("returns result success markers", () => {
    expect(
      parseQwenJsonLine(
        JSON.stringify({
          type: "result",
          subtype: "success",
        }),
      ),
    ).toEqual({
      type: "result-success",
    });
  });

  it("returns result errors with message", () => {
    expect(
      parseQwenJsonLine(
        JSON.stringify({
          type: "result",
          subtype: "error_during_execution",
          error: {
            message: "boom",
          },
        }),
      ),
    ).toEqual({
      type: "result-error",
      message: "boom",
    });
  });

  it("ignores invalid json", () => {
    expect(parseQwenJsonLine("not-json")).toEqual({
      type: "ignore",
    });
  });
});
