import Link from "next/link";
import { and, asc, eq, gte, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { formatDate, sofiaNow } from "@/lib/dates";
import { AllergenPicker } from "@/components/AllergenPicker";
import { Flash } from "@/components/Flash";
import { addChild } from "./actions";

export default async function Family({ searchParams }: { searchParams: Promise<{ error?: string; parent?: string }> }) {
  const user = await requireRole("PARENT", "OWNER");
  const { lang, d } = await getT();
  const { error, parent } = await searchParams;
  // Owners can open any parent's family exactly as the parent sees it.
  const viewAs = user.role === "OWNER" && parent ? parent : null;
  const familyId = viewAs ?? user.id;
  const [viewed] = viewAs ? await db.select().from(s.users).where(eq(s.users.id, viewAs)) : [null];
  const today = sofiaNow().date;

  const [kids, allergens] = await Promise.all([
    db.select().from(s.members).where(and(eq(s.members.parentId, familyId), eq(s.members.type, "CHILD"))).orderBy(asc(s.members.firstName)),
    db.select().from(s.allergens).orderBy(asc(s.allergens.code)),
  ]);
  const subs = kids.length
    ? await db
        .select()
        .from(s.subscriptions)
        .where(and(inArray(s.subscriptions.memberId, kids.map((k) => k.id)), gte(s.subscriptions.endDate, today)))
    : [];

  return (
    <div className="space-y-8">
      <h1 className="h1">{viewed ? viewed.name || viewed.email : d.family.title}</h1>
      {viewed && (
        <Flash>
          {d.admin.viewingAs}{" "}
          <Link className="underline" href={`/dashboard/owner/parents/${viewed.id}`}>
            {d.admin.editParent} →
          </Link>
        </Flash>
      )}
      {error === "consent" && <Flash kind="error">{d.family.consentRequired}</Flash>}

      {kids.length === 0 ? (
        <Flash>{d.family.empty}</Flash>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {kids.map((k) => {
            const mine = subs.filter((x) => x.memberId === k.id && x.status !== "CANCELLED");
            const paid = mine.filter((x) => x.status === "PAID").sort((a, b) => b.endDate.localeCompare(a.endDate))[0];
            const pending = mine.find((x) => x.status === "PENDING");
            return (
              <Link key={k.id} href={`/dashboard/family/${k.id}`} className="card block transition hover:border-brand">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-lg font-semibold">
                      {k.firstName} {k.lastName}
                    </p>
                    <p className="text-sm text-muted">
                      {d.common.grade} {k.grade}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-muted">{k.cardCode}</span>
                </div>
                <div className="mt-4 text-sm">
                  {paid ? (
                    <span className="badge bg-green-100 text-green-800">
                      {d.family.subUntil} {formatDate(paid.endDate, lang)}
                    </span>
                  ) : pending ? (
                    <span className="badge bg-amber-100 text-amber-800">{d.family.pendingPay}</span>
                  ) : (
                    <span className="badge bg-cream text-muted">{d.family.noSub}</span>
                  )}
                </div>
              </Link>
            );
          })}
        </div>
      )}

      <section className="card max-w-2xl">
        <h2 className="h2">{d.family.addChild}</h2>
        <form action={addChild} className="mt-4 space-y-4">
          {viewAs && <input type="hidden" name="parentId" value={viewAs} />}
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className="label">{d.family.firstName}</label>
              <input name="firstName" required maxLength={60} className="input" />
            </div>
            <div>
              <label className="label">{d.family.lastName}</label>
              <input name="lastName" maxLength={60} className="input" />
            </div>
            <div>
              <label className="label">{d.family.grade}</label>
              <select name="grade" required className="input" defaultValue="">
                <option value="" disabled />
                {[1, 2, 3, 4, 5, 6, 7, 8].map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div>
            <label className="label">{d.family.allergies}</label>
            <AllergenPicker all={allergens} lang={lang} />
          </div>
          <label className="flex items-start gap-2 text-xs text-muted">
            <input type="checkbox" name="consent" className="mt-0.5" />
            {d.family.consent}
          </label>
          <button className="btn-primary">{d.common.add}</button>
        </form>
      </section>
    </div>
  );
}
