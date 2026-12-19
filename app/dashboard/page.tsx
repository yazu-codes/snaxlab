import { redirect } from "next/navigation";
import { requireUser } from "@/lib/guard";

export default async function DashboardHome() {
  const user = await requireUser();
  if (user.role === "OWNER") redirect("/dashboard/owner/daily");
  if (user.role === "STAFF") redirect("/dashboard/counter");
  redirect("/dashboard/family");
}
