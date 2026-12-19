"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { randomBytes } from "node:crypto";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { hashPassword } from "@/lib/password";
import { newCardCode, quoteForMonth } from "@/lib/services";
import { firstOfMonth, lastOfMonth, nextSchoolDayOnOrAfter, schoolDaysBetween } from "@/lib/dates";
import { getClosedSet, getSettings } from "@/lib/services";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const month = z.string().regex(/^\d{4}-\d{2}$/);
const PW_ALPHABET = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const path = (parentId: string) => `/dashboard/owner/parents/${parentId}`;

function readablePassword(len = 12) {
  return Array.from(randomBytes(len), (b) => PW_ALPHABET[b % PW_ALPHABET.length]).join("");
}

async function parentOf(childId: string) {
  const [c] = await db.select({ parentId: s.members.parentId }).from(s.members).where(eq(s.members.id, childId));
  return c?.parentId ?? null;
}

// ---------- Parents ----------

export async function createParent(f: FormData) {
  await requireRole("OWNER");
  const data = z
    .object({
      email: z.string().trim().toLowerCase().email(),
      name: z.string().trim().max(80),
      phone: z.string().trim().max(40),
      password: z.string().max(200),
    })
    .parse({
      email: f.get("email"),
      name: f.get("name") ?? "",
      phone: f.get("phone") ?? "",
      password: f.get("password") ?? "",
    });
  if (data.password && data.password.length < 8) redirect("/dashboard/owner/parents?error=short");
  const [exists] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, data.email));
  if (exists) redirect(`/dashboard/owner/parents?error=taken&id=${exists.id}`);
  const [u] = await db
    .insert(s.users)
    .values({
      email: data.email,
      name: data.name || null,
      phone: data.phone || null,
      role: "PARENT",
      passwordHash: data.password ? hashPassword(data.password) : null,
      passwordSetAt: data.password ? new Date() : null,
    })
    .returning();
  redirect(path(u.id));
}

export async function updateParent(id: string, f: FormData) {
  await requireRole("OWNER");
  const data = z
    .object({
      email: z.string().trim().toLowerCase().email(),
      name: z.string().trim().max(80),
      phone: z.string().trim().max(40),
      lang: z.enum(["bg", "en"]),
    })
    .parse({ email: f.get("email"), name: f.get("name") ?? "", phone: f.get("phone") ?? "", lang: f.get("lang") });
  const [clash] = await db
    .select({ id: s.users.id })
    .from(s.users)
    .where(and(eq(s.users.email, data.email), ne(s.users.id, id)));
  if (clash) redirect(`${path(id)}?error=taken`);
  await db
    .update(s.users)
    .set({ email: data.email, name: data.name || null, phone: data.phone || null, lang: data.lang })
    .where(eq(s.users.id, id));
  redirect(`${path(id)}?saved=1`);
}

/** Owner sets or generates a parent's password. Returns a generated one so it can be shown once. */
export async function setParentPassword(
  id: string,
  _prev: { password?: string; error?: string } | null,
  f: FormData,
): Promise<{ password?: string; error?: string }> {
  await requireRole("OWNER");
  const typed = String(f.get("password") ?? "");
  const generate = f.get("generate") === "1";
  const password = generate ? readablePassword() : typed;
  if (password.length < 8) return { error: "short" };
  await db.update(s.users).set({ passwordHash: hashPassword(password), passwordSetAt: new Date() }).where(eq(s.users.id, id));
  revalidatePath(path(id));
  return { password };
}

export async function removeParentPassword(id: string) {
  await requireRole("OWNER");
  await db.update(s.users).set({ passwordHash: null, passwordSetAt: null }).where(eq(s.users.id, id));
  revalidatePath(path(id));
}

export async function deleteParent(id: string) {
  const me = await requireRole("OWNER");
  if (id === me.id) redirect(`${path(id)}?error=self`);
  // Children, subscriptions, meals and purchases cascade with the user.
  await db.delete(s.users).where(eq(s.users.id, id));
  redirect("/dashboard/owner/parents?deleted=1");
}

// ---------- Children ----------

const childSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60),
  grade: z.coerce.number().int().min(1).max(8),
  preferences: z.string().trim().max(500),
});

function readChild(f: FormData) {
  return childSchema.parse({
    firstName: f.get("firstName"),
    lastName: f.get("lastName") ?? "",
    grade: f.get("grade"),
    preferences: f.get("preferences") ?? "",
  });
}

async function writeLinks(childId: string, f: FormData) {
  const allergenIds = f.getAll("allergen").map(String).filter(Boolean);
  const favoriteIds = f.getAll("favorite").map(String).filter(Boolean);
  await db.delete(s.memberAllergens).where(eq(s.memberAllergens.memberId, childId));
  if (allergenIds.length)
    await db.insert(s.memberAllergens).values(allergenIds.map((allergenId) => ({ memberId: childId, allergenId })));
  await db.delete(s.memberFavoriteItems).where(eq(s.memberFavoriteItems.memberId, childId));
  if (favoriteIds.length)
    await db.insert(s.memberFavoriteItems).values(favoriteIds.map((menuItemId) => ({ memberId: childId, menuItemId })));
  return allergenIds.length;
}

export async function addChildFor(parentId: string, f: FormData) {
  await requireRole("OWNER");
  const data = readChild(f);
  const hasAllergies = f.getAll("allergen").filter(Boolean).length > 0;
  if (hasAllergies && f.get("consent") !== "on") redirect(`${path(parentId)}?error=consent`);
  const [child] = await db
    .insert(s.members)
    .values({
      type: "CHILD",
      ...data,
      parentId,
      cardCode: newCardCode(),
      allergyConsentAt: hasAllergies ? new Date() : null,
    })
    .returning();
  await writeLinks(child.id, f);
  redirect(`${path(parentId)}?saved=1#child-${child.id}`);
}

export async function updateChild(childId: string, f: FormData) {
  await requireRole("OWNER");
  const data = readChild(f);
  const parentId = String(f.get("parentId") ?? "");
  const [p] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.id, parentId));
  const oldParent = await parentOf(childId);
  if (!p || !oldParent) redirect(oldParent ? path(oldParent) : "/dashboard/owner/parents");
  const hasAllergies = f.getAll("allergen").filter(Boolean).length > 0;
  if (hasAllergies && f.get("consent") !== "on") redirect(`${path(oldParent!)}?error=consent#child-${childId}`);
  await db
    .update(s.members)
    .set({
      ...data,
      parentId,
      active: f.get("active") === "on",
      allergyConsentAt: hasAllergies ? new Date() : null,
    })
    .where(and(eq(s.members.id, childId), eq(s.members.type, "CHILD")));
  await writeLinks(childId, f);
  redirect(`${path(parentId)}?saved=1#child-${childId}`);
}

export async function regenerateCard(childId: string) {
  await requireRole("OWNER");
  await db.update(s.members).set({ cardCode: newCardCode() }).where(eq(s.members.id, childId));
  const parentId = await parentOf(childId);
  redirect(`${path(parentId!)}?saved=1#child-${childId}`);
}

export async function unlinkNfc(childId: string) {
  await requireRole("OWNER");
  await db.update(s.members).set({ nfcUid: null }).where(eq(s.members.id, childId));
  const parentId = await parentOf(childId);
  redirect(`${path(parentId!)}?saved=1#child-${childId}`);
}

export async function deleteChild(childId: string) {
  await requireRole("OWNER");
  const parentId = await parentOf(childId);
  await db.delete(s.members).where(and(eq(s.members.id, childId), eq(s.members.type, "CHILD")));
  redirect(parentId ? `${path(parentId)}?saved=1` : "/dashboard/owner/parents");
}

// ---------- Subscriptions ----------

const subStatus = z.enum(["PENDING", "PAID", "CANCELLED"]);

export async function createSubscription(childId: string, f: FormData) {
  const me = await requireRole("OWNER");
  const m = month.parse(f.get("month"));
  const status = subStatus.parse(f.get("status") ?? "PENDING");
  const parentId = (await parentOf(childId))!;
  let start = String(f.get("start") ?? "");
  let end = String(f.get("end") ?? "");
  let amount = String(f.get("amount") ?? "");
  if (!start || !end || !amount) {
    // Defaults: the normal quote for that month (pro-rated if it already started).
    const q = await quoteForMonth(m);
    const [settings, closed] = await Promise.all([getSettings(), getClosedSet()]);
    const days = schoolDaysBetween(firstOfMonth(m), lastOfMonth(m), closed);
    start ||= q?.startDate ?? nextSchoolDayOnOrAfter(firstOfMonth(m), closed);
    end ||= q?.endDate ?? days[days.length - 1] ?? lastOfMonth(m);
    amount ||= (q?.amount ?? settings.monthlyPrice).toFixed(2);
  }
  isoDate.parse(start);
  isoDate.parse(end);
  const amt = z.coerce.number().min(0).max(10000).parse(amount).toFixed(2);
  const inserted = await db
    .insert(s.subscriptions)
    .values({
      memberId: childId,
      month: m,
      startDate: start,
      endDate: end,
      amount: amt,
      status,
      paidAt: status === "PAID" ? new Date() : null,
      confirmedById: status === "PAID" ? me.id : null,
    })
    .onConflictDoNothing()
    .returning();
  redirect(`${path(parentId)}?${inserted.length ? "saved=1" : "error=submonth"}#child-${childId}`);
}

export async function updateSubscription(subId: string, f: FormData) {
  const me = await requireRole("OWNER");
  const [sub] = await db.select().from(s.subscriptions).where(eq(s.subscriptions.id, subId));
  if (!sub) redirect("/dashboard/owner/parents");
  const status = subStatus.parse(f.get("status"));
  const start = isoDate.parse(f.get("start"));
  const end = isoDate.parse(f.get("end"));
  const amount = z.coerce.number().min(0).max(10000).parse(f.get("amount")).toFixed(2);
  const becamePaid = status === "PAID" && sub.status !== "PAID";
  await db
    .update(s.subscriptions)
    .set({
      status,
      startDate: start,
      endDate: end < start ? start : end,
      amount,
      ...(becamePaid ? { paidAt: new Date(), confirmedById: me.id } : {}),
      ...(status !== "PAID" ? { paidAt: null, confirmedById: null } : {}),
    })
    .where(eq(s.subscriptions.id, subId));
  const parentId = (await parentOf(sub.memberId))!;
  redirect(`${path(parentId)}?saved=1#child-${sub.memberId}`);
}

export async function deleteSubscription(subId: string) {
  await requireRole("OWNER");
  const [sub] = await db.select().from(s.subscriptions).where(eq(s.subscriptions.id, subId));
  if (!sub) redirect("/dashboard/owner/parents");
  await db.delete(s.subscriptions).where(eq(s.subscriptions.id, subId));
  const parentId = (await parentOf(sub.memberId))!;
  redirect(`${path(parentId)}?saved=1#child-${sub.memberId}`);
}

// ---------- Demo family ----------

export type DemoState = { ok?: boolean; removed?: boolean; email?: string; password?: string; lines?: string[]; notes?: string[]; error?: string } | null;

/** "Create demo family" button: 1 parent, 3 children with allergies, subscriptions and meals. */
export async function demoFamily(_prev: DemoState, f: FormData): Promise<DemoState> {
  await requireRole("OWNER");
  const { createDemo, removeDemo } = await import("@/lib/demo");
  try {
    if (f.get("mode") === "remove") {
      const n = await removeDemo(db);
      revalidatePath("/dashboard/owner/parents");
      return { removed: n > 0 };
    }
    const r = await createDemo(db);
    revalidatePath("/dashboard/owner/parents");
    return { ok: true, ...r };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}
