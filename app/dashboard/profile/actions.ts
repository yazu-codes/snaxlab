"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db, schema as s } from "@/db";
import { requireUser } from "@/lib/guard";
import { hashPassword, verifyPassword } from "@/lib/password";

export async function saveProfile(f: FormData) {
  const user = await requireUser();
  const data = z
    .object({
      name: z.string().trim().max(80),
      phone: z.string().trim().max(40),
      lang: z.enum(["bg", "en"]),
    })
    .parse({ name: f.get("name") ?? "", phone: f.get("phone") ?? "", lang: f.get("lang") });
  await db
    .update(s.users)
    .set({ name: data.name || null, phone: data.phone || null, lang: data.lang })
    .where(eq(s.users.id, user.id));
  (await cookies()).set("lang", data.lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  redirect("/dashboard/profile?saved=1");
}

/** Set or change the signed-in user's own password. Changing needs the current one. */
export async function setOwnPassword(f: FormData) {
  const user = await requireUser();
  const current = String(f.get("current") ?? "");
  const next = String(f.get("next") ?? "");
  const [u] = await db.select().from(s.users).where(eq(s.users.id, user.id));
  if (u?.passwordHash && !verifyPassword(current, u.passwordHash)) redirect("/dashboard/profile?error=current");
  if (next.length < 8) redirect("/dashboard/profile?error=short");
  await db
    .update(s.users)
    .set({ passwordHash: hashPassword(next), passwordSetAt: new Date() })
    .where(eq(s.users.id, user.id));
  redirect("/dashboard/profile?pw=1");
}

export async function removeOwnPassword(f: FormData) {
  const user = await requireUser();
  const current = String(f.get("current") ?? "");
  const [u] = await db.select().from(s.users).where(eq(s.users.id, user.id));
  if (u?.passwordHash && !verifyPassword(current, u.passwordHash)) redirect("/dashboard/profile?error=current");
  await db.update(s.users).set({ passwordHash: null, passwordSetAt: null }).where(eq(s.users.id, user.id));
  redirect("/dashboard/profile?pw=0");
}
