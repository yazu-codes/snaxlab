"use server";
import { and, asc, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import {
  type LookupResult,
  describeMember,
  linkNfc,
  lookupByCard,
  markCollected,
  newCardCode,
  normaliseUid,
  recordPurchase,
  searchMembersByName,
} from "@/lib/services";

export type { LookupResult };

export async function lookupCard(raw: string): Promise<LookupResult> {
  await requireRole("STAFF");
  return lookupByCard(raw);
}

export async function collect(orderId: string, memberId: string) {
  const user = await requireRole("STAFF");
  await markCollected(orderId, { userId: user.id });
  return describeMember(memberId);
}

export async function purchase(memberId: string, lines: { menuItemId: string; qty: number }[]) {
  const user = await requireRole("STAFF");
  const p = await recordPurchase(memberId, lines, user.id);
  return p ? { total: p.total } : null;
}

export async function searchMembers(q: string) {
  await requireRole("STAFF");
  return searchMembersByName(q);
}

export async function linkCard(memberId: string, rawUid: string) {
  await requireRole("STAFF");
  return linkNfc(memberId, rawUid);
}

const adultSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60).default(""),
  contact: z.string().trim().max(120).optional(),
  uid: z.string().trim().max(64).optional(),
});

export async function createAdult(input: z.input<typeof adultSchema>): Promise<{ ok: boolean; error?: "uidInUse"; id?: string }> {
  await requireRole("STAFF");
  const data = adultSchema.parse(input);
  const uid = data.uid ? normaliseUid(data.uid) : null;
  if (uid) {
    const [taken] = await db.select({ id: s.members.id }).from(s.members).where(eq(s.members.nfcUid, uid));
    if (taken) return { ok: false, error: "uidInUse" };
  }
  const [m] = await db
    .insert(s.members)
    .values({
      type: "ADULT",
      firstName: data.firstName,
      lastName: data.lastName,
      contact: data.contact || null,
      nfcUid: uid,
      cardCode: newCardCode(),
    })
    .returning();
  return { ok: true, id: m.id };
}

export async function activeMenuItems() {
  await requireRole("STAFF");
  return db
    .select({ id: s.menuItems.id, nameBg: s.menuItems.nameBg, nameEn: s.menuItems.nameEn, priceCard: s.menuItems.priceCard })
    .from(s.menuItems)
    .where(and(eq(s.menuItems.active, true)))
    .orderBy(asc(s.menuItems.nameBg));
}
