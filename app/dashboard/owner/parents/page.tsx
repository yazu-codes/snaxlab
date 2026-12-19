import Link from "next/link";
import { asc, eq, ilike, or, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { Flash } from "@/components/Flash";
import { createParent } from "./actions";
import { DemoButton } from "./DemoButton";
import { DEMO_EMAIL } from "@/lib/demo";

export const dynamic = "force-dynamic";

export default async function Parents({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; error?: string; id?: string; deleted?: string }>;
}) {
  await requireRole("OWNER");
  const { d } = await getT();
  const A = d.admin;
  const sp = await searchParams;
  const term = `%${(sp.q ?? "").trim()}%`;
  const kids = db
    .select({ parentId: s.members.parentId, n: sql<number>`count(*)::int`.as("n") })
    .from(s.members)
    .where(eq(s.members.type, "CHILD"))
    .groupBy(s.members.parentId)
    .as("kids");
  const rows = await db
    .select({ u: s.users, n: kids.n })
    .from(s.users)
    .leftJoin(kids, eq(kids.parentId, s.users.id))
    .where(
      sp.q
        ? or(ilike(s.users.email, term), ilike(s.users.name, term), ilike(s.users.phone, term))
        : eq(s.users.role, "PARENT"),
    )
    .orderBy(asc(s.users.email))
    .limit(500);

  const [demo] = await db.select({ id: s.users.id }).from(s.users).where(eq(s.users.email, DEMO_EMAIL));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="h1">{A.parentsTitle}</h1>
        <p className="text-sm text-muted">{A.parentsHint}</p>
      </div>
      {sp.deleted && <Flash kind="ok">{A.saved}</Flash>}
      {sp.error === "short" && <Flash kind="error">{A.passwordShort}</Flash>}
      {sp.error === "taken" && (
        <Flash kind="error">
          {A.emailTaken}{" "}
          {sp.id && (
            <Link className="underline" href={`/dashboard/owner/parents/${sp.id}`}>
              {d.family.open} →
            </Link>
          )}
        </Flash>
      )}

      <section className="card">
        <h2 className="h2">{A.newParent}</h2>
        <form action={createParent} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input name="email" type="email" required placeholder={A.email} className="input" />
          <input name="name" placeholder={A.name} className="input" maxLength={80} />
          <input name="phone" placeholder={A.phone} className="input" maxLength={40} />
          <input name="password" type="password" minLength={8} autoComplete="new-password" placeholder={A.password} className="input" />
          <p className="text-xs text-muted sm:col-span-2 lg:col-span-3">{A.passwordHint}</p>
          <button className="btn-primary">{A.create}</button>
        </form>
      </section>

      <DemoButton d={d} demoParentId={demo?.id ?? null} />

      <form className="flex gap-2">
        <input name="q" defaultValue={sp.q} placeholder={A.search} className="input max-w-sm" />
        <button className="btn-ghost">{d.common.search}</button>
      </form>

      <section className="card overflow-x-auto">
        {rows.length === 0 ? (
          <p className="text-sm text-muted">{A.noParents}</p>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>{A.email}</th>
                <th>{A.name}</th>
                <th>{A.phone}</th>
                <th>{A.kids}</th>
                <th>{d.login.password}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map(({ u, n }) => (
                <tr key={u.id}>
                  <td>
                    {u.email}
                    {u.role !== "PARENT" && <span className="badge ml-2 bg-cream text-muted">{u.role}</span>}
                  </td>
                  <td>{u.name}</td>
                  <td>{u.phone}</td>
                  <td>{n ?? 0}</td>
                  <td className="text-muted">{u.passwordHash ? "✓" : "—"}</td>
                  <td className="text-right">
                    <Link href={`/dashboard/owner/parents/${u.id}`} className="btn-ghost btn-sm">
                      {d.family.open}
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
