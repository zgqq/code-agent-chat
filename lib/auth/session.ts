import { createHmac, timingSafeEqual } from "node:crypto";

type SessionTokenPayload = {
  iat: number;
  pf: string;
};

type CreateSessionTokenArgs = {
  sessionSecret: string;
  passwordFingerprint: string;
  issuedAtMs?: number;
};

type VerifySessionTokenArgs = {
  token: string;
  sessionSecret: string;
  expectedPasswordFingerprint: string;
};

type VerifySessionTokenResult =
  | {
      isValid: true;
      issuedAtMs: number;
    }
  | {
      isValid: false;
      reason: "invalid_format" | "invalid_signature" | "invalid_payload" | "password_changed";
    };

export function createSessionToken({
  sessionSecret,
  passwordFingerprint,
  issuedAtMs = Date.now(),
}: CreateSessionTokenArgs): string {
  const payload = encodePayload({
    iat: issuedAtMs,
    pf: passwordFingerprint,
  });
  const signature = signPayload(payload, sessionSecret);
  return `${payload}.${signature}`;
}

export function verifySessionToken({
  token,
  sessionSecret,
  expectedPasswordFingerprint,
}: VerifySessionTokenArgs): VerifySessionTokenResult {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) {
    return {
      isValid: false,
      reason: "invalid_format",
    };
  }

  const expectedSignature = signPayload(payload, sessionSecret);
  if (!safeEqual(signature, expectedSignature)) {
    return {
      isValid: false,
      reason: "invalid_signature",
    };
  }

  const parsedPayload = decodePayload(payload);
  if (!parsedPayload) {
    return {
      isValid: false,
      reason: "invalid_payload",
    };
  }

  if (parsedPayload.pf !== expectedPasswordFingerprint) {
    return {
      isValid: false,
      reason: "password_changed",
    };
  }

  return {
    isValid: true,
    issuedAtMs: parsedPayload.iat,
  };
}

function encodePayload(payload: SessionTokenPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodePayload(payload: string): SessionTokenPayload | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(payload, "base64url").toString("utf8"),
    ) as Partial<SessionTokenPayload>;
    if (typeof parsed.iat !== "number" || typeof parsed.pf !== "string") {
      return null;
    }
    return {
      iat: parsed.iat,
      pf: parsed.pf,
    };
  } catch {
    return null;
  }
}

function signPayload(payload: string, sessionSecret: string): string {
  return createHmac("sha256", sessionSecret)
    .update(payload)
    .digest("base64url");
}

function safeEqual(left: string, right: string): boolean {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  if (leftBuffer.length !== rightBuffer.length) {
    return false;
  }

  return timingSafeEqual(leftBuffer, rightBuffer);
}
