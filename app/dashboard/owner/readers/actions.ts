"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/guard";
import { createReader, repairReader, revokeReader } from "@/lib/readers";

export async function addReader(f: FormData) {
  await requireRole("OWNER");
  const name = String(f.get("name") ?? "").trim().slice(0, 60) || "Reader";
  const r = await createReader(name, f.get("canLink") === "on");
  redirect(`/dashboard/owner/readers?show=${r.id}`);
}

export async function newPairCode(id: string) {
  await requireRole("OWNER");
  await repairReader(id);
  redirect(`/dashboard/owner/readers?show=${id}`);
}

export async function revoke(id: string) {
  await requireRole("OWNER");
  await revokeReader(id);
  revalidatePath("/dashboard/owner/readers");
}
