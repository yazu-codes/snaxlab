import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Password hashes look like `scrypt:16384:8:1:<salt>:<hash>` (base64url).
 * The same format is produced by `node scripts/rw-json.mjs hash-password`.
 */
export function hashPassword(password: string) {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
  return `scrypt:16384:8:1:${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export function verifyPassword(password: string, stored: string | undefined | null) {
  if (!stored) return false;
  const parts = stored.trim().split(":");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, saltB64, hashB64] = parts;
  const expected = Buffer.from(hashB64, "base64url");
  const actual = scryptSync(password, Buffer.from(saltB64, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
  });
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Very small in-memory brute-force guard: 5 failures per email+IP per 15 minutes. */
const failures = new Map<string, { count: number; until: number }>();
export function tooManyAttempts(key: string) {
  const f = failures.get(key);
  return Boolean(f && f.count >= 5 && f.until > Date.now());
}
export function recordFailure(key: string) {
  const now = Date.now();
  const f = failures.get(key);
  if (!f || f.until < now) failures.set(key, { count: 1, until: now + 15 * 60_000 });
  else f.count++;
}
export function clearFailures(key: string) {
  failures.delete(key);
}
