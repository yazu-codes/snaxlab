import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { loc } from "@/lib/i18n";
import { addDays, formatDate, isBeforeCutoff, nextSchoolDayOnOrAfter, sofiaNow } from "@/lib/dates";
import { getClosedSet, getSettings, kitchenSummary, lockIfDue } from "@/lib/services";
import { Flash } from "@/components/Flash";
import { PrintButton } from "@/components/PrintButton";

export const dynamic = "force-dynamic";

export default async function Kitchen({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  await requireRole("STAFF");
  const { lang, d } = await getT();
  const K = d.kitchen;
  const [settings, closed] = await Promise.all([getSettings(), getClosedSet()]);
  await lockIfDue();

  const now = sofiaNow();
  const fallback =
    now.hour >= settings.cutoffHour
      ? nextSchoolDayOnOrAfter(addDays(now.date, 1), closed)
      : nextSchoolDayOnOrAfter(now.date, closed);
  const sp = await searchParams;
  const date = sp.date && /^\d{4}-\d{2}-\d{2}$/.test(sp.date) ? sp.date : fallback;
  const { counts, orders } = await kitchenSummary(date);
  const open = isBeforeCutoff(date, settings.cutoffHour);
  const total = counts.reduce((a, c) => a + c.count, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="h1">{K.title}</h1>
          <p className="text-muted cap">
            {K.forDate} {formatDate(date, lang, { weekday: "long", year: "numeric" })}
          </p>
        </div>
        <form className="no-print flex items-end gap-2">
          <input type="date" name="date" defaultValue={date} className="input w-auto" />
          <button className="btn-ghost">{d.common.search}</button>
          <PrintButton label={K.print} />
        </form>
      </div>
      <Flash>{open ? K.openNote : K.lockedNote}</Flash>

      {orders.length === 0 ? (
        <p className="text-muted">{K.nothing}</p>
      ) : (
        <>
          <section className="card">
            <h2 className="h2">
              {K.counts} · {total}
            </h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {counts.map((c) => (
                <div
                  key={c.id}
                  className={`flex items-center justify-between rounded-xl px-4 py-3 ${c.id === "none" ? "bg-red-50 text-red-800" : "bg-cream"}`}
                >
                  <span className="font-medium">{c.id === "none" ? K.noSafe : loc(c, "name", lang)}</span>
                  <span className="font-display text-3xl font-bold">{c.count}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="card">
            <h2 className="h2">{K.perChild}</h2>
            <table className="table mt-3">
              <thead>
                <tr>
                  <th>{d.common.grade}</th>
                  <th>{d.common.name}</th>
                  <th>{d.nav.menu}</th>
                  <th>{d.counter.allergies}</th>
                  <th>{d.common.status}</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.orderId}>
                    <td>{o.grade}</td>
                    <td>
                      {o.firstName} {o.lastName}
                    </td>
                    <td>
                      {o.itemId ? loc(o, "name", lang) : <span className="text-red-700">{K.noSafe}</span>}
                      {o.source === "DEFAULT" && <span className="ml-1 text-xs text-muted">({d.child.defaultMeal})</span>}
                    </td>
                    <td className="text-red-700">{o.allergens.map((a) => loc(a, "name", lang)).join(", ")}</td>
                    <td>{o.status === "COLLECTED" ? "✓" : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
