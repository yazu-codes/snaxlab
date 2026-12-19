import { asc, gte } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { formatDate, sofiaNow } from "@/lib/dates";
import { closeDay, reopenDay } from "../actions";

export default async function Calendar() {
  await requireRole("OWNER");
  const { lang, d } = await getT();
  const O = d.owner;
  const today = sofiaNow().date;
  const days = await db.select().from(s.closedDays).where(gte(s.closedDays.date, today)).orderBy(asc(s.closedDays.date));
  return (
    <div className="space-y-6">
      <div>
        <h1 className="h1">{O.calendarTitle}</h1>
        <p className="max-w-2xl text-sm text-muted">{O.calendarHint}</p>
      </div>
      <section className="card">
        <form action={closeDay} className="flex flex-wrap items-end gap-3">
          <div>
            <label className="label">{d.common.date}</label>
            <input type="date" name="date" required min={today} className="input" />
          </div>
          <div>
            <label className="label">→ ({lang === "bg" ? "по желание" : "optional"})</label>
            <input type="date" name="to" min={today} className="input" />
          </div>
          <div className="min-w-48 flex-1">
            <label className="label">{O.reason}</label>
            <input name="reason" className="input" />
          </div>
          <button className="btn-primary">{d.common.add}</button>
        </form>
      </section>
      <section className="card">
        {days.length === 0 ? (
          <p className="text-sm text-muted">{d.common.none}</p>
        ) : (
          <table className="table">
            <tbody>
              {days.map((x) => (
                <tr key={x.date}>
                  <td className="cap">{formatDate(x.date, lang, { weekday: "long", year: "numeric" })}</td>
                  <td className="text-muted">{x.reason}</td>
                  <td className="text-right">
                    <form action={reopenDay.bind(null, x.date)}>
                      <button className="btn-ghost btn-sm">{d.common.delete}</button>
                    </form>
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
