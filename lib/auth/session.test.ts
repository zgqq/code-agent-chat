import {
  createSessionToken,
  verifySessionToken,
} from "@/lib/auth/session";

describe("session token signing", () => {
  const sessionSecret = "test-session-secret";
  const passwordFingerprint = "pw-fingerprint-v1";

  it("round-trips a signed token", () => {
    const token = createSessionToken({
      sessionSecret,
      passwordFingerprint,
      issuedAtMs: 1_710_000_000_000,
    });

    expect(
      verifySessionToken({
        token,
        sessionSecret,
        expectedPasswordFingerprint: passwordFingerprint,
      }),
    ).toEqual({
      isValid: true,
      issuedAtMs: 1_710_000_000_000,
    });
  });

  it("rejects a tampered token", () => {
    const token = createSessionToken({
      sessionSecret,
      passwordFingerprint,
      issuedAtMs: 1_710_000_000_000,
    });

    const tamperedToken = `${token}x`;

    expect(
      verifySessionToken({
        token: tamperedToken,
        sessionSecret,
        expectedPasswordFingerprint: passwordFingerprint,
      }),
    ).toEqual({
      isValid: false,
      reason: "invalid_signature",
    });
  });

  it("rejects a token from an outdated password version", () => {
    const token = createSessionToken({
      sessionSecret,
      passwordFingerprint,
      issuedAtMs: 1_710_000_000_000,
    });

    expect(
      verifySessionToken({
        token,
        sessionSecret,
        expectedPasswordFingerprint: "pw-fingerprint-v2",
      }),
    ).toEqual({
      isValid: false,
      reason: "password_changed",
    });
  });
});
