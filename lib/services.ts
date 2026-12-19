import "server-only";
import { and, asc, eq, gte, ilike, inArray, lte, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import {
  type ISODate,
  addDays,
  firstEditableDate,
  isBeforeCutoff,
  isSchoolDay,
  monthOf,
  sofiaNow,
} from "./dates";
import { extendByOneDay, quoteMonth, shiftPast } from "./billing";

// ---------- Settings ----------

export const DEFAULT_SETTINGS = {
  monthly_price: "70.00",
  cutoff_hour: "19",
  reminder_hour: "17",
  address: "",
  opening_hours_bg: "Пон–Пет 7:00–18:00",
  opening_hours_en: "Mon–Fri 7:00–18:00",
};
export type SettingKey = keyof typeof DEFAULT_SETTINGS;

export async function getSettings() {
  const rows = await db.select().from(s.settings);
  const out = { ...DEFAULT_SETTINGS };
  for (const r of rows) if (r.key in out) out[r.key as SettingKey] = r.value;
  return {
    ...out,
    monthlyPrice: Number(out.monthly_price),
    cutoffHour: Number(out.cutoff_hour),
    reminderHour: Number(out.reminder_hour),
  };
}

export async function setSetting(key: SettingKey, value: string) {
  await db
    .insert(s.settings)
    .values({ key, value })
    .onConflictDoUpdate({ target: s.settings.key, set: { value } });
}

// ---------- Calendar ----------

export async function getClosedSet(): Promise<Set<ISODate>> {
  const rows = await db.select({ date: s.closedDays.date }).from(s.closedDays);
  return new Set(rows.map((r) => r.date));
}

// ---------- Cards ----------

const CARD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function newCardCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return "SNX-" + Array.from(bytes, (b) => CARD_ALPHABET[b % CARD_ALPHABET.length]).join("");
}

/** Normalise an NFC UID typed by a USB reader (hex or decimal, with/without separators). */
export function normaliseUid(raw: string) {
  return raw.trim().toUpperCase().replace(/[\s:-]/g, "");
}

export async function findMemberByCard(raw: string) {
  const code = raw.trim();
  const uid = normaliseUid(raw);
  const [m] = await db
    .select()
    .from(s.members)
    .where(or(eq(s.members.cardCode, code), eq(s.members.nfcUid, uid)))
    .limit(1);
  return m ?? null;
}

// ---------- Allergens ----------

export async function memberAllergenIds(memberId: string) {
  const rows = await db
    .select({ id: s.memberAllergens.allergenId })
    .from(s.memberAllergens)
    .where(eq(s.memberAllergens.memberId, memberId));
  return rows.map((r) => r.id);
}

async function itemAllergenMap(itemIds: string[]) {
  const map = new Map<string, Set<string>>();
  if (itemIds.length === 0) return map;
  const rows = await db.select().from(s.menuItemAllergens).where(inArray(s.menuItemAllergens.menuItemId, itemIds));
  for (const r of rows) {
    if (!map.has(r.menuItemId)) map.set(r.menuItemId, new Set());
    map.get(r.menuItemId)!.add(r.allergenId);
  }
  return map;
}

export async function memberFavoriteIds(memberId: string) {
  const rows = await db
    .select({ id: s.memberFavoriteItems.menuItemId })
    .from(s.memberFavoriteItems)
    .where(eq(s.memberFavoriteItems.memberId, memberId));
  return rows.map((r) => r.id);
}

// ---------- Daily menu ----------

export async function getDailyMenu(date: ISODate) {
  return db
    .select({
      id: s.menuItems.id,
      nameBg: s.menuItems.nameBg,
      nameEn: s.menuItems.nameEn,
      descriptionBg: s.menuItems.descriptionBg,
      descriptionEn: s.menuItems.descriptionEn,
      kind: s.menuItems.kind,
      isDefault: s.dailyMenuItems.isDefault,
    })
    .from(s.dailyMenuItems)
    .innerJoin(s.menuItems, eq(s.menuItems.id, s.dailyMenuItems.menuItemId))
    .where(eq(s.dailyMenuItems.date, date))
    .orderBy(asc(s.dailyMenuItems.position));
}

/** Daily menu for a member with unsafe items removed. */
export async function getSafeMenu(date: ISODate, memberId: string) {
  const [menu, mine] = await Promise.all([getDailyMenu(date), memberAllergenIds(memberId)]);
  const map = await itemAllergenMap(menu.map((m) => m.id));
  const blocked = new Set(mine);
  return menu.filter((m) => ![...(map.get(m.id) ?? [])].some((a) => blocked.has(a)));
}

// ---------- Subscriptions ----------

export async function memberSubscriptions(memberId: string) {
  return db
    .select()
    .from(s.subscriptions)
    .where(eq(s.subscriptions.memberId, memberId))
    .orderBy(asc(s.subscriptions.startDate));
}

/** Paid subscription covering `date`, if any. */
export async function paidCoverage(memberId: string, date: ISODate) {
  const [sub] = await db
    .select()
    .from(s.subscriptions)
    .where(
      and(
        eq(s.subscriptions.memberId, memberId),
        eq(s.subscriptions.status, "PAID"),
        lte(s.subscriptions.startDate, date),
        gte(s.subscriptions.endDate, date),
      ),
    )
    .limit(1);
  return sub ?? null;
}

export async function quoteForMonth(month: string) {
  const [settings, closed] = await Promise.all([getSettings(), getClosedSet()]);
  return quoteMonth(month, settings.monthlyPrice, firstEditableDate(settings.cutoffHour), closed);
}

/** Latest end date of this child's other live subscriptions before `month`. */
async function previousEnd(memberId: string, month: string) {
  const subs = await memberSubscriptions(memberId);
  const ends = subs.filter((x) => x.status !== "CANCELLED" && x.month < month).map((x) => x.endDate);
  return ends.length ? ends.sort().at(-1)! : null;
}

export async function requestSubscription(memberId: string, month: string) {
  const raw = await quoteForMonth(month);
  if (!raw) throw new Error("NO_SCHOOL_DAYS_LEFT");
  const q = shiftPast(raw, await previousEnd(memberId, month), await getClosedSet());
  await db
    .insert(s.subscriptions)
    .values({ memberId, month, startDate: q.startDate, endDate: q.endDate, amount: q.amount.toFixed(2) })
    .onConflictDoNothing();
}

/**
 * Owner confirms a cash payment. If the pending quote's start date has
 * already passed, the period and amount are re-quoted from today so the
 * family only pays for days they can still use.
 */
export async function confirmPayment(subscriptionId: string, confirmedById: string) {
  const [sub] = await db.select().from(s.subscriptions).where(eq(s.subscriptions.id, subscriptionId));
  if (!sub || sub.status !== "PENDING") throw new Error("NOT_PENDING");
  const [settings, closed] = await Promise.all([getSettings(), getClosedSet()]);
  const earliest = firstEditableDate(settings.cutoffHour);
  let { startDate, endDate, amount } = sub;
  if (startDate < earliest) {
    const raw = quoteMonth(sub.month, settings.monthlyPrice, earliest, closed);
    if (!raw) throw new Error("NO_SCHOOL_DAYS_LEFT");
    const q = shiftPast(raw, await previousEnd(sub.memberId, sub.month), closed);
    startDate = q.startDate;
    endDate = q.endDate;
    amount = q.amount.toFixed(2);
  }
  await db
    .update(s.subscriptions)
    .set({ status: "PAID", paidAt: new Date(), confirmedById, startDate, endDate, amount })
    .where(eq(s.subscriptions.id, subscriptionId));
}

/** Live amount due for a pending subscription if paid right now. */
export async function liveAmount(sub: typeof s.subscriptions.$inferSelect) {
  const settings = await getSettings();
  if (sub.status !== "PENDING" || sub.startDate >= firstEditableDate(settings.cutoffHour)) return Number(sub.amount);
  const q = await quoteForMonth(sub.month);
  return q?.amount ?? 0;
}

async function extendSubscription(memberId: string, subscriptionId: string) {
  const [subs, closed] = await Promise.all([memberSubscriptions(memberId), getClosedSet()]);
  const live = subs.filter((x) => x.status !== "CANCELLED");
  const changed = extendByOneDay(live, subscriptionId, closed);
  for (const c of changed) {
    await db
      .update(s.subscriptions)
      .set({ startDate: c.startDate, endDate: c.endDate })
      .where(eq(s.subscriptions.id, c.id));
  }
}

// ---------- Meal orders ----------

export type OrderError = "AFTER_CUTOFF" | "NOT_SCHOOL_DAY" | "NOT_COVERED" | "UNSAFE_OR_UNAVAILABLE" | "ALREADY_SKIPPED";

/** `force` (owner only) ignores the cutoff, so the shop can fix orders any time. */
async function assertEditable(memberId: string, date: ISODate, force = false): Promise<OrderError | null> {
  const [settings, closed] = await Promise.all([getSettings(), getClosedSet()]);
  if (!isSchoolDay(date, closed)) return "NOT_SCHOOL_DAY";
  if (!force && !isBeforeCutoff(date, settings.cutoffHour)) return "AFTER_CUTOFF";
  if (!(await paidCoverage(memberId, date))) return "NOT_COVERED";
  return null;
}

export async function chooseMeal(memberId: string, date: ISODate, menuItemId: string, force = false): Promise<OrderError | null> {
  const err = await assertEditable(memberId, date, force);
  if (err) return err;
  const safe = await getSafeMenu(date, memberId);
  if (!safe.some((m) => m.id === menuItemId)) return "UNSAFE_OR_UNAVAILABLE";

  const [existing] = await db
    .select()
    .from(s.mealOrders)
    .where(and(eq(s.mealOrders.memberId, memberId), eq(s.mealOrders.date, date)));
  // A skipped day has already been added to the end of the subscription.
  if (existing?.status === "SKIPPED") return "ALREADY_SKIPPED";
  if (existing?.status === "COLLECTED") return "AFTER_CUTOFF";
  await db
    .insert(s.mealOrders)
    .values({ memberId, date, menuItemId, source: "CHOSEN", status: "PLANNED" })
    .onConflictDoUpdate({
      target: [s.mealOrders.memberId, s.mealOrders.date],
      set: { menuItemId, source: "CHOSEN", updatedAt: new Date() },
    });
  return null;
}

/** Skip a day before the cutoff → subscription runs one school day longer. */
export async function skipDay(memberId: string, date: ISODate, force = false): Promise<OrderError | null> {
  const err = await assertEditable(memberId, date, force);
  if (err) return err;
  const sub = (await paidCoverage(memberId, date))!;
  const [existing] = await db
    .select()
    .from(s.mealOrders)
    .where(and(eq(s.mealOrders.memberId, memberId), eq(s.mealOrders.date, date)));
  if (existing?.status === "SKIPPED") return null;
  await db
    .insert(s.mealOrders)
    .values({ memberId, date, menuItemId: null, source: "CHOSEN", status: "SKIPPED" })
    .onConflictDoUpdate({
      target: [s.mealOrders.memberId, s.mealOrders.date],
      set: { status: "SKIPPED", menuItemId: null, updatedAt: new Date() },
    });
  await extendSubscription(memberId, sub.id);
  return null;
}

/** Children with a paid subscription covering `date`. */
async function coveredChildren(date: ISODate) {
  return db
    .select({ member: s.members })
    .from(s.subscriptions)
    .innerJoin(s.members, eq(s.members.id, s.subscriptions.memberId))
    .where(
      and(
        eq(s.subscriptions.status, "PAID"),
        lte(s.subscriptions.startDate, date),
        gte(s.subscriptions.endDate, date),
        eq(s.members.active, true),
      ),
    );
}

/**
 * Lock `date` after the cutoff: every covered child without an order gets
 * the default meal, or the first option that is safe for their allergies.
 * Idempotent — safe to run many times.
 */
export async function lockDay(date: ISODate) {
  const closed = await getClosedSet();
  if (!isSchoolDay(date, closed)) return { assigned: 0, noSafeOption: 0 };
  const children = await coveredChildren(date);
  const existing = await db
    .select({ memberId: s.mealOrders.memberId })
    .from(s.mealOrders)
    .where(eq(s.mealOrders.date, date));
  const has = new Set(existing.map((e) => e.memberId));
  let assigned = 0;
  let noSafeOption = 0;
  for (const { member } of children) {
    if (has.has(member.id)) continue;
    const safe = await getSafeMenu(date, member.id);
    const favs = new Set(await memberFavoriteIds(member.id));
    const pick = safe.find((m) => favs.has(m.id)) ?? safe.find((m) => m.isDefault) ?? safe[0];
    if (!pick) noSafeOption++;
    await db
      .insert(s.mealOrders)
      .values({ memberId: member.id, date, menuItemId: pick?.id ?? null, source: "DEFAULT", status: "PLANNED" })
      .onConflictDoNothing();
    assigned++;
  }
  return { assigned, noSafeOption };
}

/** Lock the next day if we're past today's cutoff (called lazily by views). */
export async function lockIfDue() {
  const settings = await getSettings();
  const now = sofiaNow();
  const today = now.date;
  // Today is always locked once it has started.
  await lockDay(today);
  if (now.hour >= settings.cutoffHour) await lockDay(addDays(today, 1));
}

/** Parents of covered children who haven't chosen for `date` yet. */
export async function parentsToRemind(date: ISODate) {
  const children = await coveredChildren(date);
  const ordered = await db
    .select({ memberId: s.mealOrders.memberId })
    .from(s.mealOrders)
    .where(eq(s.mealOrders.date, date));
  const has = new Set(ordered.map((o) => o.memberId));
  const pending = children.filter((c) => !has.has(c.member.id) && c.member.parentId);
  const parentIds = [...new Set(pending.map((p) => p.member.parentId!))];
  if (parentIds.length === 0) return [];
  const parents = await db.select().from(s.users).where(inArray(s.users.id, parentIds));
  return parents.map((p) => ({
    parent: p,
    kids: pending.filter((c) => c.member.parentId === p.id).map((c) => c.member.firstName),
  }));
}

// ---------- Kitchen ----------

export async function kitchenSummary(date: ISODate) {
  const rows = await db
    .select({
      orderId: s.mealOrders.id,
      status: s.mealOrders.status,
      source: s.mealOrders.source,
      itemId: s.menuItems.id,
      nameBg: s.menuItems.nameBg,
      nameEn: s.menuItems.nameEn,
      memberId: s.members.id,
      firstName: s.members.firstName,
      lastName: s.members.lastName,
      grade: s.members.grade,
    })
    .from(s.mealOrders)
    .innerJoin(s.members, eq(s.members.id, s.mealOrders.memberId))
    .leftJoin(s.menuItems, eq(s.menuItems.id, s.mealOrders.menuItemId))
    .where(and(eq(s.mealOrders.date, date), inArray(s.mealOrders.status, ["PLANNED", "COLLECTED"])))
    .orderBy(asc(s.members.grade), asc(s.members.firstName));

  const memberIds = rows.map((r) => r.memberId);
  const allergenRows = memberIds.length
    ? await db
        .select({ memberId: s.memberAllergens.memberId, nameBg: s.allergens.nameBg, nameEn: s.allergens.nameEn })
        .from(s.memberAllergens)
        .innerJoin(s.allergens, eq(s.allergens.id, s.memberAllergens.allergenId))
        .where(inArray(s.memberAllergens.memberId, memberIds))
    : [];
  const allergensBy = new Map<string, { nameBg: string; nameEn: string }[]>();
  for (const a of allergenRows) {
    if (!allergensBy.has(a.memberId)) allergensBy.set(a.memberId, []);
    allergensBy.get(a.memberId)!.push(a);
  }

  const counts = new Map<string, { nameBg: string; nameEn: string; count: number; collected: number }>();
  for (const r of rows) {
    const key = r.itemId ?? "none";
    const c = counts.get(key) ?? { nameBg: r.nameBg ?? "—", nameEn: r.nameEn ?? "—", count: 0, collected: 0 };
    c.count++;
    if (r.status === "COLLECTED") c.collected++;
    counts.set(key, c);
  }
  return {
    counts: [...counts.entries()].map(([id, c]) => ({ id, ...c })).sort((a, b) => b.count - a.count),
    orders: rows.map((r) => ({ ...r, allergens: allergensBy.get(r.memberId) ?? [] })),
  };
}

// ---------- Counter ----------

export async function todaysOrder(memberId: string) {
  const today = sofiaNow().date;
  await lockDay(today);
  const [row] = await db
    .select({ order: s.mealOrders, item: s.menuItems })
    .from(s.mealOrders)
    .leftJoin(s.menuItems, eq(s.menuItems.id, s.mealOrders.menuItemId))
    .where(and(eq(s.mealOrders.memberId, memberId), eq(s.mealOrders.date, today)));
  return row ?? null;
}

export async function markCollected(orderId: string, by: { userId?: string; readerId?: string }) {
  const res = await db
    .update(s.mealOrders)
    .set({ status: "COLLECTED", collectedAt: new Date(), collectedById: by.userId ?? null, collectedByReaderId: by.readerId ?? null })
    .where(and(eq(s.mealOrders.id, orderId), eq(s.mealOrders.status, "PLANNED")))
    .returning({ id: s.mealOrders.id });
  return res.length === 1;
}

export async function recordPurchase(memberId: string, lines: { menuItemId: string; qty: number }[], staffId: string) {
  const ids = lines.map((l) => l.menuItemId);
  if (ids.length === 0) return null;
  const items = await db.select().from(s.menuItems).where(inArray(s.menuItems.id, ids));
  const byId = new Map(items.map((i) => [i.id, i]));
  const rows = lines
    .filter((l) => byId.has(l.menuItemId) && l.qty > 0)
    .map((l) => {
      const it = byId.get(l.menuItemId)!;
      return { menuItemId: it.id, name: it.nameBg, qty: l.qty, price: it.priceCard };
    });
  const total = rows.reduce((sum, r) => sum + Number(r.price) * r.qty, 0);
  const [p] = await db
    .insert(s.purchases)
    .values({ memberId, items: rows, total: total.toFixed(2), recordedById: staffId })
    .returning();
  return p;
}

export type MemberCard = {
  ok: true;
  member: { id: string; type: "CHILD" | "ADULT"; name: string; grade: number | null; hasNfc: boolean };
  allergens: { nameBg: string; nameEn: string }[];
  today: null | {
    orderId: string;
    status: "PLANNED" | "SKIPPED" | "COLLECTED";
    collectedAt: string | null;
    item: null | { nameBg: string; nameEn: string };
  };
};
export type LookupResult = { ok: false; reason: "notFound" | "inactive" } | MemberCard;

/** What the counter / reader shows for a member. Only what staff need. */
export async function describeMember(memberId: string): Promise<LookupResult> {
  const [m] = await db.select().from(s.members).where(eq(s.members.id, memberId));
  if (!m) return { ok: false, reason: "notFound" };
  if (!m.active) return { ok: false, reason: "inactive" };
  const allergens = await db
    .select({ nameBg: s.allergens.nameBg, nameEn: s.allergens.nameEn })
    .from(s.memberAllergens)
    .innerJoin(s.allergens, eq(s.allergens.id, s.memberAllergens.allergenId))
    .where(eq(s.memberAllergens.memberId, m.id));
  const t = m.type === "CHILD" ? await todaysOrder(m.id) : null;
  return {
    ok: true,
    member: { id: m.id, type: m.type, name: `${m.firstName} ${m.lastName}`.trim(), grade: m.grade, hasNfc: Boolean(m.nfcUid) },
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

export async function lookupByCard(raw: string): Promise<LookupResult> {
  if (!raw.trim()) return { ok: false, reason: "notFound" };
  const m = await findMemberByCard(raw);
  if (!m) return { ok: false, reason: "notFound" };
  return describeMember(m.id);
}

export async function searchMembersByName(q: string) {
  if (q.trim().length < 2) return [];
  const term = `%${q.trim()}%`;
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
    .where(and(eq(s.members.active, true), or(ilike(s.members.firstName, term), ilike(s.members.lastName, term), ilike(s.members.cardCode, term))))
    .orderBy(asc(s.members.firstName))
    .limit(10);
}

/** Link an NFC chip UID to a member. Refuses UIDs already used by someone else. */
export async function linkNfc(memberId: string, rawUid: string): Promise<{ ok: boolean; error?: "uidInUse" | "invalid" }> {
  const uid = normaliseUid(rawUid);
  if (!uid || !/^[0-9A-Z]{4,32}$/.test(uid)) return { ok: false, error: "invalid" };
  const [taken] = await db.select({ id: s.members.id }).from(s.members).where(eq(s.members.nfcUid, uid));
  if (taken && taken.id !== memberId) return { ok: false, error: "uidInUse" };
  const res = await db.update(s.members).set({ nfcUid: uid }).where(eq(s.members.id, memberId)).returning({ id: s.members.id });
  return res.length ? { ok: true } : { ok: false, error: "invalid" };
}

// ---------- Closed days ----------

/** Closing a day that paid subscriptions cover extends those subscriptions. */
export async function addClosedDay(date: ISODate, reason: string) {
  const affected = await db
    .select()
    .from(s.subscriptions)
    .where(and(eq(s.subscriptions.status, "PAID"), lte(s.subscriptions.startDate, date), gte(s.subscriptions.endDate, date)));
  const inserted = await db.insert(s.closedDays).values({ date, reason }).onConflictDoNothing().returning();
  if (inserted.length === 0) return;
  for (const sub of affected) {
    const [skipped] = await db
      .select()
      .from(s.mealOrders)
      .where(and(eq(s.mealOrders.memberId, sub.memberId), eq(s.mealOrders.date, date)));
    // If they'd already skipped it, the extension was already granted.
    if (skipped?.status !== "SKIPPED") await extendSubscription(sub.memberId, sub.id);
    await db.delete(s.mealOrders).where(and(eq(s.mealOrders.memberId, sub.memberId), eq(s.mealOrders.date, date)));
  }
}

export async function removeClosedDay(date: ISODate) {
  await db.delete(s.closedDays).where(eq(s.closedDays.date, date));
}

// ---------- Stats ----------

export async function salesSummary(from: ISODate, to: ISODate) {
  const [row] = await db
    .select({
      count: sql<number>`count(*)::int`,
      total: sql<string>`coalesce(sum(${s.purchases.total}), 0)::text`,
    })
    .from(s.purchases)
    .where(
      and(
        gte(s.purchases.createdAt, new Date(`${from}T00:00:00+02:00`)),
        lte(s.purchases.createdAt, new Date(`${addDays(to, 1)}T00:00:00+02:00`)),
      ),
    );
  return row;
}

export { monthOf };
