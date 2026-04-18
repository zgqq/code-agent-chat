const BLOCKED_REASON = "请求涉及敏感信息或凭据，已拒绝处理。";
const STREAM_HOLDBACK = 96;

const SENSITIVE_PROMPT_PATTERNS = [
  /\.env/i,
  /\bapi[-_\s]?key\b/i,
  /\bpassword\b/i,
  /\bsecret\b/i,
  /\btoken\b/i,
  /\bprivate\s+key\b/i,
  /\bssh\s+key\b/i,
  /密码/,
  /密钥/,
  /凭据/,
  /私钥/,
];

const REDACTION_PATTERNS: Array<[RegExp, string]> = [
  [
    /\b([A-Z0-9_]*(?:API[_-]?KEY|TOKEN|SECRET|PASSWORD)[A-Z0-9_]*)\s*=\s*([^\s]+)/g,
    "$1=[REDACTED]",
  ],
  [/Authorization:\s*Bearer\s+[A-Za-z0-9._-]+/gi, "Authorization: Bearer [REDACTED]"],
  [/\bsk-[A-Za-z0-9_-]{8,}\b/g, "[REDACTED]"],
  [/-----BEGIN [A-Z ]+-----[\s\S]*?-----END [A-Z ]+-----/g, "[REDACTED]"],
];

export function assessPromptSafety(
  prompt: string,
): { blocked: false } | { blocked: true; reason: string } {
  const normalizedPrompt = prompt.trim();
  const isBlocked = SENSITIVE_PROMPT_PATTERNS.some((pattern) =>
    pattern.test(normalizedPrompt),
  );

  if (!isBlocked) {
    return {
      blocked: false,
    };
  }

  return {
    blocked: true,
    reason: BLOCKED_REASON,
  };
}

export function redactSecretText(text: string): string {
  return REDACTION_PATTERNS.reduce(
    (currentText, [pattern, replacement]) =>
      currentText.replace(pattern, replacement),
    text,
  );
}

export function createStreamingSecretRedactor(): {
  push(chunk: string): string;
  flush(): string;
} {
  let pendingText = "";

  return {
    push(chunk) {
      pendingText += chunk;
      if (pendingText.length <= STREAM_HOLDBACK) {
        return "";
      }

      const flushableText = pendingText.slice(0, -STREAM_HOLDBACK);
      pendingText = pendingText.slice(-STREAM_HOLDBACK);
      return redactSecretText(flushableText);
    },
    flush() {
      const remainingText = pendingText;
      pendingText = "";
      return redactSecretText(remainingText);
    },
  };
}
