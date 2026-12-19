import Link from "next/link";
import { asc, eq, gte, sql } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { addDays, formatDate, isSchoolDay, nextSchoolDayAfter, nextSchoolDayOnOrAfter, sofiaNow } from "@/lib/dates";
import { getClosedSet } from "@/lib/services";
import { Flash } from "@/components/Flash";
import { copyDailyMenu, saveDailyMenu } from "../actions";

export default async function DailyMenu({ searchParams }: { searchParams: Promise<{ date?: string; saved?: string }> }) {
  await requireRole("OWNER");
  const { lang, d } = await getT();
  const O = d.owner;
  const closed = await getClosedSet();
  const today = sofiaNow().date;
  const sp = await searchParams;
  const date =
    sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : nextSchoolDayAfter(today, closed);

  const [items, current, upcoming] = await Promise.all([
    db.select().from(s.menuItems).where(eq(s.menuItems.active, true)).orderBy(asc(s.menuItems.nameBg)),
    db.select().from(s.dailyMenuItems).where(eq(s.dailyMenuItems.date, date)).orderBy(asc(s.dailyMenuItems.position)),
    db
      .select({ date: s.dailyMenuItems.date, n: sql<number>`count(*)::int` })
      .from(s.dailyMenuItems)
      .where(gte(s.dailyMenuItems.date, today))
      .groupBy(s.dailyMenuItems.date),
  ]);
  const chosen = new Set(current.map((c) => c.menuItemId));
  const def = current.find((c) => c.isDefault)?.menuItemId;
  const published = new Map(upcoming.map((u) => [u.date, u.n]));

  // Next 10 school days strip.
  const strip: string[] = [];
  for (let x = nextSchoolDayOnOrAfter(today, closed); strip.length < 10; x = nextSchoolDayAfter(x, closed)) strip.push(x);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="h1">{O.dailyTitle}</h1>
        <p className="text-sm text-muted">{O.dailyHint}</p>
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {strip.map((x) => (
          <Link
            key={x}
            href={`?date=${x}`}
            className={`min-w-24 rounded-xl border px-3 py-2 text-center text-sm ${
              x === date ? "border-brand bg-brand/10" : "border-line bg-white"
            }`}
          >
            <span className="block cap">{formatDate(x, lang)}</span>
            <span className={`text-xs ${published.get(x) ? "text-green-700" : "text-red-700"}`}>
              {published.get(x) ? `${published.get(x)} ✓` : "—"}
            </span>
          </Link>
        ))}
      </div>

      {sp.saved && <Flash kind="ok">✓</Flash>}
      {!isSchoolDay(date, closed) && <Flash kind="error">{d.child.errors.NOT_SCHOOL_DAY}</Flash>}

      <section className="card">
        <h2 className="h2 cap">{formatDate(date, lang, { weekday: "long", year: "numeric" })}</h2>
        <form action={saveDailyMenu.bind(null, date)} className="mt-4 space-y-2">
          {items.map((it) => (
            <div key={it.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
              <label className="flex items-center gap-3 text-sm">
                <input type="checkbox" name="item" value={it.id} defaultChecked={chosen.has(it.id)} />
                {lang === "bg" ? it.nameBg : it.nameEn}
                {it.kind === "COMBO" && <span className="badge bg-cream text-muted">{O.combo}</span>}
              </label>
              <label className="flex items-center gap-1 text-xs text-muted">
                <input type="radio" name="default" value={it.id} defaultChecked={def === it.id} />
                {O.makeDefault}
              </label>
            </div>
          ))}
          <button className="btn-primary">{d.common.save}</button>
        </form>
      </section>

      <section className="card">
        <form action={copyDailyMenu.bind(null, date)} className="flex flex-wrap items-end gap-2">
          <div>
            <label className="label">{O.copyFrom}</label>
            <input type="date" name="from" defaultValue={addDays(date, -7)} className="input" />
          </div>
          <button className="btn-ghost">{O.copy}</button>
        </form>
      </section>
    </div>
  );
}
