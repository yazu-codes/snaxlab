import "server-only";
import { redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { auth } from "@/auth";
import { db, schema as s } from "@/db";

type Role = "PARENT" | "STAFF" | "OWNER";

export async function requireUser() {
  const session = await auth();
  if (!session?.user?.id) redirect("/login");
  return session.user;
}

/** OWNER can do everything STAFF can. */
export async function requireRole(...roles: Role[]) {
  const user = await requireUser();
  const ok = roles.includes(user.role) || (user.role === "OWNER" && roles.includes("STAFF"));
  if (!ok) redirect("/dashboard");
  return user;
}

/** Ensure the child belongs to the signed-in parent (owners may see all). */
export async function requireOwnChild(memberId: string) {
  const user = await requireUser();
  const where =
    user.role === "OWNER"
      ? and(eq(s.members.id, memberId), eq(s.members.type, "CHILD"))
      : and(eq(s.members.id, memberId), eq(s.members.parentId, user.id));
  const [child] = await db.select().from(s.members).where(where);
  if (!child) redirect("/dashboard/family");
  return { user, child };
}
