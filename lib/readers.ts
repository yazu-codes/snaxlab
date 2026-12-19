import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db, schema as s } from "@/db";

const PAIR_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const PAIR_TTL_MIN = 15;

const sha256 = (v: string) => createHash("sha256").update(v).digest("hex");

function newPairCode() {
  const b = randomBytes(8);
  return Array.from(b, (x) => PAIR_ALPHABET[x % PAIR_ALPHABET.length]).join("");
}

/** Owner creates a reader; returns a one-time pairing code (valid 15 min). */
export async function createReader(name: string, canLink: boolean) {
  const pairCode = newPairCode();
  const [r] = await db
    .insert(s.readers)
    .values({ name, canLink, pairCode, pairExpiresAt: new Date(Date.now() + PAIR_TTL_MIN * 60_000) })
    .returning();
  return r;
}

/** New pairing code for an existing reader. The old token stops working. */
export async function repairReader(id: string) {
  const pairCode = newPairCode();
  await db
    .update(s.readers)
    .set({ pairCode, pairExpiresAt: new Date(Date.now() + PAIR_TTL_MIN * 60_000), tokenHash: null, revokedAt: null })
    .where(eq(s.readers.id, id));
}

export async function revokeReader(id: string) {
  await db.update(s.readers).set({ revokedAt: new Date(), tokenHash: null, pairCode: null }).where(eq(s.readers.id, id));
}

/** Exchange a pairing code for a long-lived device token (shown once). */
export async function pairReader(code: string) {
  const clean = code.trim().toUpperCase();
  if (!/^[A-Z0-9]{8}$/.test(clean)) return null;
  const [r] = await db
    .select()
    .from(s.readers)
    .where(and(eq(s.readers.pairCode, clean), gt(s.readers.pairExpiresAt, new Date()), isNull(s.readers.revokedAt)));
  if (!r) return null;
  const token = "rdr_" + randomBytes(32).toString("base64url");
  await db
    .update(s.readers)
    .set({ tokenHash: sha256(token), pairCode: null, pairExpiresAt: null, lastSeenAt: new Date() })
    .where(eq(s.readers.id, r.id));
  return { token, name: r.name, canLink: r.canLink };
}

export type Reader = typeof s.readers.$inferSelect;

/** Authenticate a request by its `Authorization: Bearer rdr_…` header. */
export async function readerFromRequest(req: Request): Promise<Reader | null> {
  const h = req.headers.get("authorization") ?? "";
  const token = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!token.startsWith("rdr_")) return null;
  const [r] = await db
    .select()
    .from(s.readers)
    .where(and(eq(s.readers.tokenHash, sha256(token)), isNull(s.readers.revokedAt)));
  if (!r) return null;
  // Touch at most once a minute.
  if (!r.lastSeenAt || Date.now() - r.lastSeenAt.getTime() > 60_000)
    await db.update(s.readers).set({ lastSeenAt: new Date() }).where(eq(s.readers.id, r.id));
  return r;
}

/** Wrap a reader API handler with auth, JSON parsing and no-store caching. */
export function readerHandler(fn: (reader: Reader, body: Record<string, unknown>, req: Request) => Promise<unknown>) {
  return async (req: Request) => {
    const reader = await readerFromRequest(req);
    if (!reader) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    let body: Record<string, unknown> = {};
    if (req.method === "POST") body = await req.json().catch(() => ({}));
    try {
      const out = await fn(reader, body, req);
      return NextResponse.json(out, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      if (e instanceof Response) return e;
      console.error("[reader api]", e);
      return NextResponse.json({ error: "server" }, { status: 500 });
    }
  };
}
