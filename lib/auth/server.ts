import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createSessionToken, verifySessionToken } from "@/lib/auth/session";
import { getEnv } from "@/lib/config/env";
import { getSessionPasswordFingerprint } from "@/lib/settings/store";

const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30;

export async function hasValidSession(): Promise<boolean> {
  const session = await readSession();
  return session !== null;
}

export async function requirePageSession(): Promise<void> {
  if (await hasValidSession()) {
    return;
  }

  redirect("/login");
}

export async function redirectIfAuthenticated(): Promise<void> {
  if (!(await hasValidSession())) {
    return;
  }

  redirect("/");
}

export async function writeSessionCookie(): Promise<void> {
  const env = getEnv();
  const passwordFingerprint = await getSessionPasswordFingerprint();
  const token = createSessionToken({
    sessionSecret: env.sessionSecret,
    passwordFingerprint,
  });

  const cookieStore = await cookies();
  cookieStore.set(env.sessionCookieName, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(getEnv().sessionCookieName);
}

async function readSession(): Promise<{ issuedAtMs: number } | null> {
  const env = getEnv();
  const cookieStore = await cookies();
  const token = cookieStore.get(env.sessionCookieName)?.value;

  if (!token) {
    return null;
  }

  const passwordFingerprint = await getSessionPasswordFingerprint();
  const verification = verifySessionToken({
    token,
    sessionSecret: env.sessionSecret,
    expectedPasswordFingerprint: passwordFingerprint,
  });

  if (!verification.isValid) {
    return null;
  }

  return {
    issuedAtMs: verification.issuedAtMs,
  };
}
