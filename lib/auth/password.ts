import { createHash, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const HASH_KEY_LENGTH = 64;
const SALT_LENGTH = 16;

export function hashPassword(password: string): string {
  const salt = randomBytes(SALT_LENGTH).toString("hex");
  const passwordHash = scryptSync(password, salt, HASH_KEY_LENGTH).toString("hex");
  return `${salt}:${passwordHash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, passwordHash] = storedHash.split(":");
  if (!salt || !passwordHash) {
    return false;
  }

  const candidateHash = scryptSync(password, salt, HASH_KEY_LENGTH);
  const expectedHash = Buffer.from(passwordHash, "hex");

  if (candidateHash.length !== expectedHash.length) {
    return false;
  }

  return timingSafeEqual(candidateHash, expectedHash);
}

export function getPasswordFingerprint(passwordHash: string): string {
  return createHash("sha256").update(passwordHash).digest("hex");
}
