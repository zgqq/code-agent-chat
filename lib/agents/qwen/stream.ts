type ParsedQwenJsonLine =
  | {
      type: "text-delta";
      text: string;
    }
  | {
      type: "result-success";
    }
  | {
      type: "result-error";
      message: string;
    }
  | {
      type: "ignore";
    };

export function parseQwenJsonLine(line: string): ParsedQwenJsonLine {
  try {
    const parsedLine = JSON.parse(line) as {
      type?: string;
      subtype?: string;
      error?: { message?: string };
      event?: {
        type?: string;
        delta?: {
          type?: string;
          text?: string;
        };
      };
    };

    if (
      parsedLine.type === "stream_event" &&
      parsedLine.event?.type === "content_block_delta" &&
      parsedLine.event.delta?.type === "text_delta" &&
      typeof parsedLine.event.delta.text === "string"
    ) {
      return {
        type: "text-delta",
        text: parsedLine.event.delta.text,
      };
    }

    if (parsedLine.type === "result" && parsedLine.subtype === "success") {
      return {
        type: "result-success",
      };
    }

    if (parsedLine.type === "result") {
      return {
        type: "result-error",
        message: parsedLine.error?.message ?? "Qwen 执行失败。",
      };
    }
  } catch {
    return {
      type: "ignore",
    };
  }

  return {
    type: "ignore",
  };
}
