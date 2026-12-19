"use server";
import { and, asc, eq, ilike, or } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import {
  findMemberByCard,
  markCollected,
  newCardCode,
  normaliseUid,
  recordPurchase,
  todaysOrder,
} from "@/lib/services";

export type LookupResult =
  | { ok: false; reason: "notFound" | "inactive" }
  | {
      ok: true;
      member: {
        id: string;
        type: "CHILD" | "ADULT";
        name: string;
        grade: number | null;
        hasNfc: boolean;
      };
      allergens: { nameBg: string; nameEn: string }[];
      today: null | {
        orderId: string;
        status: "PLANNED" | "SKIPPED" | "COLLECTED";
        collectedAt: string | null;
        item: null | { nameBg: string; nameEn: string };
      };
    };

export async function lookupCard(raw: string): Promise<LookupResult> {
  await requireRole("STAFF");
  if (!raw.trim()) return { ok: false, reason: "notFound" };
  const m = await findMemberByCard(raw);
  if (!m) return { ok: false, reason: "notFound" };
  if (!m.active) return { ok: false, reason: "inactive" };
  return describe(m.id);
}

async function describe(memberId: string): Promise<LookupResult> {
  const [m] = await db.select().from(s.members).where(eq(s.members.id, memberId));
  if (!m) return { ok: false, reason: "notFound" };
  const allergens = await db
    .select({ nameBg: s.allergens.nameBg, nameEn: s.allergens.nameEn })
    .from(s.memberAllergens)
    .innerJoin(s.allergens, eq(s.allergens.id, s.memberAllergens.allergenId))
    .where(eq(s.memberAllergens.memberId, m.id));
  const t = m.type === "CHILD" ? await todaysOrder(m.id) : null;
  return {
    ok: true,
    member: {
      id: m.id,
      type: m.type,
      name: `${m.firstName} ${m.lastName}`.trim(),
      grade: m.grade,
      hasNfc: Boolean(m.nfcUid),
    },
    allergens,
    today: t
      ? {
          orderId: t.order.id,
          status: t.order.status,
          collectedAt: t.order.collectedAt?.toISOString() ?? null,
          item: t.item ? { nameBg: t.item.nameBg, nameEn: t.item.nameEn } : null,
        }
      : null,
  };
}

export async function collect(orderId: string, memberId: string) {
  const user = await requireRole("STAFF");
  await markCollected(orderId, user.id);
  return describe(memberId);
}

export async function purchase(memberId: string, lines: { menuItemId: string; qty: number }[]) {
  const user = await requireRole("STAFF");
  const p = await recordPurchase(memberId, lines, user.id);
  return p ? { total: p.total } : null;
}

export async function searchMembers(q: string) {
  await requireRole("STAFF");
  const term = `%${q.trim()}%`;
  if (q.trim().length < 2) return [];
  return db
    .select({
      id: s.members.id,
      firstName: s.members.firstName,
      lastName: s.members.lastName,
      grade: s.members.grade,
      type: s.members.type,
      nfcUid: s.members.nfcUid,
    })
    .from(s.members)
    .where(or(ilike(s.members.firstName, term), ilike(s.members.lastName, term), ilike(s.members.cardCode, term)))
    .orderBy(asc(s.members.firstName))
    .limit(10);
}

export async function linkCard(memberId: string, rawUid: string): Promise<{ ok: boolean; error?: "uidInUse" }> {
  await requireRole("STAFF");
  const uid = normaliseUid(rawUid);
  if (!uid) return { ok: false };
  const [taken] = await db.select({ id: s.members.id }).from(s.members).where(eq(s.members.nfcUid, uid));
  if (taken && taken.id !== memberId) return { ok: false, error: "uidInUse" };
  await db.update(s.members).set({ nfcUid: uid }).where(eq(s.members.id, memberId));
  return { ok: true };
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
