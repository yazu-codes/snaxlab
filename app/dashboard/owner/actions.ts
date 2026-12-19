"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { and, eq, notInArray } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { addClosedDay, confirmPayment, removeClosedDay, setSetting, type SettingKey } from "@/lib/services";

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const money = z.coerce.number().min(0).max(10000).transform((n) => n.toFixed(2));

// ---------- Menu items ----------

const itemSchema = z.object({
  nameBg: z.string().trim().min(1).max(80),
  nameEn: z.string().trim().min(1).max(80),
  descriptionBg: z.string().trim().max(300).default(""),
  descriptionEn: z.string().trim().max(300).default(""),
  kind: z.enum(["SINGLE", "COMBO"]),
  priceWalkIn: money,
  priceCard: money,
  active: z.boolean(),
});

function parseItem(f: FormData) {
  return itemSchema.parse({
    nameBg: f.get("nameBg"),
    nameEn: f.get("nameEn"),
    descriptionBg: f.get("descriptionBg") ?? "",
    descriptionEn: f.get("descriptionEn") ?? "",
    kind: f.get("kind"),
    priceWalkIn: f.get("priceWalkIn"),
    priceCard: f.get("priceCard"),
    active: f.get("active") === "on",
  });
}

async function setItemAllergens(menuItemId: string, f: FormData) {
  const ids = f.getAll("allergen").map(String).filter(Boolean);
  await db.delete(s.menuItemAllergens).where(eq(s.menuItemAllergens.menuItemId, menuItemId));
  if (ids.length) await db.insert(s.menuItemAllergens).values(ids.map((allergenId) => ({ menuItemId, allergenId })));
}

export async function createItem(f: FormData) {
  await requireRole("OWNER");
  const [it] = await db.insert(s.menuItems).values(parseItem(f)).returning();
  await setItemAllergens(it.id, f);
  revalidatePath("/dashboard/owner/menu");
}

export async function updateItem(id: string, f: FormData) {
  await requireRole("OWNER");
  await db.update(s.menuItems).set(parseItem(f)).where(eq(s.menuItems.id, id));
  await setItemAllergens(id, f);
  revalidatePath("/dashboard/owner/menu");
}

// ---------- Daily menu ----------

export async function saveDailyMenu(date: string, f: FormData) {
  await requireRole("OWNER");
  isoDate.parse(date);
  const ids = f.getAll("item").map(String).filter(Boolean).slice(0, 6);
  const def = String(f.get("default") ?? "");
  await db.transaction(async (tx) => {
    await tx.delete(s.dailyMenuItems).where(eq(s.dailyMenuItems.date, date));
    if (ids.length)
      await tx.insert(s.dailyMenuItems).values(
        ids.map((menuItemId, position) => ({
          date,
          menuItemId,
          position,
          isDefault: def ? menuItemId === def : position === 0,
        })),
      );
    // Choices for items no longer on the menu are dropped; those kids get the default at lock time.
    const stale = and(eq(s.mealOrders.date, date), eq(s.mealOrders.status, "PLANNED"));
    await tx.delete(s.mealOrders).where(ids.length ? and(stale, notInArray(s.mealOrders.menuItemId, ids)) : stale);
  });
  revalidatePath("/dashboard/owner/daily");
  redirect(`/dashboard/owner/daily?date=${date}&saved=1`);
}

export async function copyDailyMenu(date: string, f: FormData) {
  await requireRole("OWNER");
  const from = isoDate.parse(String(f.get("from") ?? ""));
  isoDate.parse(date);
  const src = await db.select().from(s.dailyMenuItems).where(eq(s.dailyMenuItems.date, from));
  await db.transaction(async (tx) => {
    await tx.delete(s.dailyMenuItems).where(eq(s.dailyMenuItems.date, date));
    if (src.length) await tx.insert(s.dailyMenuItems).values(src.map((r) => ({ ...r, date })));
  });
  redirect(`/dashboard/owner/daily?date=${date}`);
}

// ---------- Calendar ----------

export async function closeDay(f: FormData) {
  await requireRole("OWNER");
  const date = isoDate.parse(String(f.get("date") ?? ""));
  const to = String(f.get("to") ?? "");
  const reason = String(f.get("reason") ?? "").slice(0, 100);
  // Optional range: close every weekday from date to `to`.
  const end = to && isoDate.safeParse(to).success && to >= date ? to : date;
  const { addDays, isWeekend } = await import("@/lib/dates");
  for (let d = date; d <= end; d = addDays(d, 1)) if (!isWeekend(d)) await addClosedDay(d, reason);
  revalidatePath("/dashboard/owner/calendar");
}

export async function reopenDay(date: string) {
  await requireRole("OWNER");
  await removeClosedDay(isoDate.parse(date));
  revalidatePath("/dashboard/owner/calendar");
}

// ---------- Payments ----------

export async function markPaid(subscriptionId: string) {
  const user = await requireRole("OWNER");
  await confirmPayment(subscriptionId, user.id);
  revalidatePath("/dashboard/owner/payments");
}

export async function cancelSubscription(subscriptionId: string) {
  await requireRole("OWNER");
  await db
    .update(s.subscriptions)
    .set({ status: "CANCELLED" })
    .where(and(eq(s.subscriptions.id, subscriptionId), eq(s.subscriptions.status, "PENDING")));
  revalidatePath("/dashboard/owner/payments");
}

// ---------- Members ----------

export async function setMemberActive(memberId: string, active: boolean) {
  await requireRole("OWNER");
  await db.update(s.members).set({ active }).where(eq(s.members.id, memberId));
  revalidatePath("/dashboard/owner/members");
}

// ---------- Settings ----------

export async function saveSettings(f: FormData) {
  await requireRole("OWNER");
  const schema = z.object({
    monthly_price: money,
    cutoff_hour: z.coerce.number().int().min(0).max(23).transform(String),
    reminder_hour: z.coerce.number().int().min(0).max(23).transform(String),
    address: z.string().max(200),
    opening_hours_bg: z.string().max(200),
    opening_hours_en: z.string().max(200),
  });
  const data = schema.parse(Object.fromEntries(f.entries()));
  for (const [k, v] of Object.entries(data)) await setSetting(k as SettingKey, v);
  revalidatePath("/", "layout");
  redirect("/dashboard/owner/settings?saved=1");
}

export async function setUserRole(f: FormData) {
  const me = await requireRole("OWNER");
  const email = String(f.get("email") ?? "").trim().toLowerCase();
  const role = z.enum(["PARENT", "STAFF", "OWNER"]).parse(f.get("role"));
  const [u] = await db.select().from(s.users).where(eq(s.users.email, email));
  if (!u) redirect("/dashboard/owner/settings?error=nouser");
  if (u.id === me.id && role !== "OWNER") redirect("/dashboard/owner/settings?error=self");
  await db.update(s.users).set({ role }).where(eq(s.users.id, u.id));
  redirect("/dashboard/owner/settings?saved=1");
}
