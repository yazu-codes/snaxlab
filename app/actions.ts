"use server";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { auth, signIn, signOut } from "@/auth";
import { db, schema as s } from "@/db";

export async function setLang(lang: "bg" | "en") {
  (await cookies()).set("lang", lang, { path: "/", maxAge: 60 * 60 * 24 * 365, sameSite: "lax" });
  const session = await auth();
  if (session?.user?.id) await db.update(s.users).set({ lang }).where(eq(s.users.id, session.user.id));
  revalidatePath("/", "layout");
}

export async function emailSignIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  await signIn("email", { email, redirectTo: "/dashboard", redirect: false });
  redirect("/login/check");
}

export async function passwordSignIn(formData: FormData) {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const password = String(formData.get("password") ?? "");
  try {
    await signIn("admin-password", { email, password, redirect: false });
  } catch {
    redirect("/login?error=password");
  }
  redirect("/dashboard");
}

export async function googleSignIn() {
  await signIn("google", { redirectTo: "/dashboard" });
}

export async function doSignOut() {
  await signOut({ redirectTo: "/" });
}
