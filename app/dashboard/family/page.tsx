import Link from "next/link";
import { and, asc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { fill, loc } from "@/lib/i18n";
import { formatDate } from "@/lib/dates";
import { capitalise, dayInSentence, dayLabel, deadlineDay } from "@/lib/dayLabel";
import { childOverview, type ChildOverview } from "@/lib/parentView";
import { AllergenPicker } from "@/components/AllergenPicker";
import { Flash } from "@/components/Flash";
import { addChild, subscribe } from "./actions";
import type { Dict, Lang } from "@/lib/i18n";

export const dynamic = "force-dynamic";

const monthName = (m: string, lang: Lang) =>
  formatDate(`${m}-01`, lang, { weekday: undefined, day: undefined, month: "long" });

function StatusCard({ ov, d, lang }: { ov: ChildOverview; d: Dict; lang: Lang }) {
  const P = d.parent;
  const { child } = ov;
  const href = `/dashboard/family/${child.id}`;
  const label = (date: string) => dayLabel(date, ov.today, lang, d);
  const deadline = (v: { deadline: { date: string; hour: number } }) =>
    fill(P.deadline, { time: `${v.deadline.hour}:00`, day: deadlineDay(v.deadline.date, ov.today, lang, d) });

  let main: React.ReactNode;
  if (ov.pending) {
    main = (
      <div className="rounded-2xl bg-amber-50 p-4 text-amber-900">
        <p className="text-lg font-semibold">{fill(P.pay, { amount: `€${ov.pending.amount.toFixed(2)}` })}</p>
      </div>
    );
  } else if (!ov.hasCoverage) {
    main = (
      <div className="rounded-2xl bg-cream p-4">
        <p className="text-lg font-semibold">{P.noSub}</p>
        {ov.offer && (
          <form action={subscribe.bind(null, child.id, ov.offer.month)} className="mt-3">
            <button className="btn-primary w-full py-3 text-base">
              {fill(P.subscribe, { month: monthName(ov.offer.month, lang), amount: `€${ov.offer.amount.toFixed(2)}` })}
            </button>
            <p className="mt-2 text-sm text-muted">{P.subscribeHint}</p>
          </form>
        )}
      </div>
    );
  } else if (ov.needsChoice) {
    const v = ov.needsChoice;
    main = (
      <div className="rounded-2xl bg-red-50 p-4 text-red-900">
        <p className="text-lg font-semibold">{fill(P.chooseFor, { day: dayInSentence(v.date, ov.today, lang, d) })}</p>
        <p className="mt-1 text-sm">{deadline(v)}</p>
        <Link href={`${href}?day=${v.date}`} className="btn-primary mt-3 w-full py-3 text-base">
          {P.chooseBtn}
        </Link>
      </div>
    );
  } else if (ov.next) {
    const v = ov.next;
    const meal = v.item ? loc(v.item, "name", lang) : "";
    main = (
      <div className="rounded-2xl bg-green-50 p-4 text-green-900">
        <p className="text-lg font-semibold">
          {capitalise(label(v.date))}: {v.state === "skipped" ? P.skipped : meal}
        </p>
        <div className="mt-2 flex items-center justify-between gap-3">
          <span className="text-sm">{v.state === "chosen" ? P.chosen : v.state === "default" ? P.defaultGiven : ""}</span>
          <Link href={`${href}?day=${v.date}`} className="btn-ghost btn-sm">
            {P.changeBtn}
          </Link>
        </div>
      </div>
    );
  } else {
    main = <div className="rounded-2xl bg-green-50 p-4 text-green-900">{P.allSet}</div>;
  }

  const todayV = ov.todayView;
  return (
    <section className="card space-y-3">
      <Link href={href} className="flex items-center justify-between">
        <span>
          <span className="text-xl font-semibold">{child.firstName}</span>{" "}
          <span className="text-sm text-muted">
            {child.lastName} · {d.common.grade} {child.grade}
          </span>
        </span>
        <span className="text-2xl text-muted" aria-hidden>
          ›
        </span>
      </Link>
      {main}
      {todayV && todayV.item && todayV.date !== ov.next?.date && (
        <p className="text-sm text-muted">
          {P.today}: {loc(todayV.item, "name", lang)}
          {todayV.state === "collected" ? ` · ${P.collected}` : ""}
        </p>
      )}
      {ov.paidUntil && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
          <span>{fill(P.paidUntil, { date: formatDate(ov.paidUntil, lang, { weekday: undefined }) })}</span>
          {ov.offer && (
            <form action={subscribe.bind(null, child.id, ov.offer.month)}>
              <button className="btn-ghost btn-sm">
                {fill(P.renew, { month: monthName(ov.offer.month, lang), amount: `€${ov.offer.amount.toFixed(2)}` })}
              </button>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

export default async function Family({ searchParams }: { searchParams: Promise<{ error?: string; parent?: string }> }) {
  const user = await requireRole("PARENT", "OWNER");
  const { lang, d } = await getT();
  const P = d.parent;
  const { error, parent } = await searchParams;
  // Owners can open any parent's family exactly as the parent sees it.
  const viewAs = user.role === "OWNER" && parent ? parent : null;
  const familyId = viewAs ?? user.id;
  const [viewed] = viewAs ? await db.select().from(s.users).where(eq(s.users.id, viewAs)) : [null];

  const [kids, allergens] = await Promise.all([
    db
      .select()
      .from(s.members)
      .where(and(eq(s.members.parentId, familyId), eq(s.members.type, "CHILD"), eq(s.members.active, true)))
      .orderBy(asc(s.members.firstName)),
    db.select().from(s.allergens).orderBy(asc(s.allergens.code)),
  ]);
  const overviews = await Promise.all(kids.map((k) => childOverview(k)));

  return (
    <div className="space-y-5">
      <h1 className="h1">{viewed ? viewed.name || viewed.email : P.myKids}</h1>
      {viewed && (
        <Flash>
          {d.admin.viewingAs}{" "}
          <Link className="underline" href={`/dashboard/owner/parents/${viewed.id}`}>
            {d.admin.editParent} →
          </Link>
        </Flash>
      )}
      {error === "consent" && <Flash kind="error">{d.family.consentRequired}</Flash>}
      {error === "NO_SCHOOL_DAYS_LEFT" && <Flash kind="error">{d.child.errors.NO_SCHOOL_DAYS_LEFT}</Flash>}

      {overviews.map((ov) => (
        <StatusCard key={ov.child.id} ov={ov} d={d} lang={lang} />
      ))}

      <details className="card" open={kids.length === 0}>
        <summary className="cursor-pointer text-lg font-semibold">{kids.length === 0 ? P.addChildTitle : P.addChild}</summary>
        {kids.length === 0 && <p className="mt-1 text-sm text-muted">{P.firstChild}</p>}
        <form action={addChild} className="mt-4 space-y-4">
          {viewAs && <input type="hidden" name="parentId" value={viewAs} />}
          <div className="grid grid-cols-2 gap-3">
            <div className="col-span-2 sm:col-span-1">
              <label className="label">{d.family.firstName}</label>
              <input name="firstName" required maxLength={60} className="input py-3 text-base" />
            </div>
            <div>
              <label className="label">{d.family.lastName}</label>
              <input name="lastName" maxLength={60} className="input py-3 text-base" />
            </div>
            <div>
              <label className="label">{d.family.grade}</label>
              <select name="grade" required className="input py-3 text-base" defaultValue="">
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
          <button className="btn-primary w-full py-3 text-base">{d.common.add}</button>
        </form>
      </details>
    </div>
  );
}
