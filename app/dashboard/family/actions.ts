"use server";
import { revalidatePath } from "next/cache";
import { nextDayNeedingChoice } from "@/lib/parentView";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { requireOwnChild, requireUser } from "@/lib/guard";
import { chooseMeal, newCardCode, requestSubscription, skipDay } from "@/lib/services";

const childSchema = z.object({
  firstName: z.string().trim().min(1).max(60),
  lastName: z.string().trim().max(60).default(""),
  grade: z.coerce.number().int().min(1).max(8),
});

function allergenIdsFrom(form: FormData) {
  return form.getAll("allergen").map(String).filter(Boolean);
}

export async function addChild(form: FormData) {
  const user = await requireUser();
  // Owners adding from a parent's family view add to that parent.
  const asParent = user.role === "OWNER" ? String(form.get("parentId") ?? "") : "";
  const parentId = asParent || user.id;
  const data = childSchema.parse({
    firstName: form.get("firstName"),
    lastName: form.get("lastName") ?? "",
    grade: form.get("grade"),
  });
  const allergenIds = allergenIdsFrom(form);
  const consent = form.get("consent") === "on";
  if (allergenIds.length > 0 && !consent)
    redirect(asParent ? `/dashboard/family?parent=${asParent}&error=consent` : "/dashboard/family?error=consent");

  const [child] = await db
    .insert(s.members)
    .values({
      type: "CHILD",
      ...data,
      parentId,
      cardCode: newCardCode(),
      allergyConsentAt: allergenIds.length ? new Date() : null,
    })
    .returning();
  if (allergenIds.length)
    await db.insert(s.memberAllergens).values(allergenIds.map((allergenId) => ({ memberId: child.id, allergenId })));
  // Parents land back on "My children"; owners viewing a family stay in that view.
  redirect(asParent ? `/dashboard/family?parent=${asParent}` : "/dashboard/family");
}

export async function updateAllergies(memberId: string, form: FormData) {
  await requireOwnChild(memberId);
  const allergenIds = allergenIdsFrom(form);
  const consent = form.get("consent") === "on";
  if (allergenIds.length > 0 && !consent) redirect(`/dashboard/family/${memberId}?error=consent`);
  await db.delete(s.memberAllergens).where(eq(s.memberAllergens.memberId, memberId));
  if (allergenIds.length)
    await db.insert(s.memberAllergens).values(allergenIds.map((allergenId) => ({ memberId, allergenId })));
  await db
    .update(s.members)
    .set({ allergyConsentAt: allergenIds.length ? new Date() : null })
    .where(eq(s.members.id, memberId));
  revalidatePath(`/dashboard/family/${memberId}`);
}

export async function removeChild(memberId: string) {
  const { user, child } = await requireOwnChild(memberId);
  if (user.role === "OWNER") {
    await db.delete(s.members).where(and(eq(s.members.id, memberId), eq(s.members.type, "CHILD")));
    redirect(child.parentId ? `/dashboard/owner/parents/${child.parentId}` : "/dashboard/owner/parents");
  }
  await db.delete(s.members).where(and(eq(s.members.id, memberId), eq(s.members.parentId, user.id)));
  redirect("/dashboard/family");
}

export async function subscribe(memberId: string, month: string) {
  await requireOwnChild(memberId);
  if (!/^\d{4}-\d{2}$/.test(month)) throw new Error("bad month");
  try {
    await requestSubscription(memberId, month);
  } catch {
    redirect(`/dashboard/family/${memberId}?error=NO_SCHOOL_DAYS_LEFT`);
  }
  revalidatePath(`/dashboard/family/${memberId}`);
  revalidatePath("/dashboard/family");
}

export async function pickMeal(memberId: string, date: string, menuItemId: string) {
  const { user, child } = await requireOwnChild(memberId);
  const err = await chooseMeal(memberId, date, menuItemId, user.role === "OWNER");
  if (err) redirect(`/dashboard/family/${memberId}?day=${date}&error=${err}`);
  // Jump to the next day that still needs a choice, so parents can tap through the week.
  const next = await nextDayNeedingChoice(child, date);
  redirect(`/dashboard/family/${memberId}?day=${next ?? date}&saved=${date}`);
}

export async function skip(memberId: string, date: string) {
  const { user } = await requireOwnChild(memberId);
  const err = await skipDay(memberId, date, user.role === "OWNER");
  if (err) redirect(`/dashboard/family/${memberId}?day=${date}&error=${err}`);
  redirect(`/dashboard/family/${memberId}?day=${date}`);
}

/** Parent (or owner) edits a child's preference notes and favourite items. */
export async function updatePreferences(memberId: string, form: FormData) {
  await requireOwnChild(memberId);
  const preferences = String(form.get("preferences") ?? "").trim().slice(0, 500);
  const favoriteIds = form.getAll("favorite").map(String).filter(Boolean);
  await db.update(s.members).set({ preferences }).where(eq(s.members.id, memberId));
  await db.delete(s.memberFavoriteItems).where(eq(s.memberFavoriteItems.memberId, memberId));
  if (favoriteIds.length)
    await db.insert(s.memberFavoriteItems).values(favoriteIds.map((menuItemId) => ({ memberId, menuItemId })));
  revalidatePath(`/dashboard/family/${memberId}`);
}
