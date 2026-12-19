import { desc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { firstOfMonth, monthOf, sofiaNow } from "@/lib/dates";
import { salesSummary } from "@/lib/services";

export default async function Sales() {
  await requireRole("OWNER");
  const { lang, d } = await getT();
  const O = d.owner;
  const today = sofiaNow().date;
  const [day, month, recent] = await Promise.all([
    salesSummary(today, today),
    salesSummary(firstOfMonth(monthOf(today)), today),
    db
      .select({ p: s.purchases, m: s.members })
      .from(s.purchases)
      .innerJoin(s.members, eq(s.members.id, s.purchases.memberId))
      .orderBy(desc(s.purchases.createdAt))
      .limit(50),
  ]);
  return (
    <div className="space-y-6">
      <h1 className="h1">{O.salesTitle}</h1>
      <div className="grid gap-4 sm:grid-cols-2">
        {[
          [O.today, day],
          [O.thisMonth, month],
        ].map(([label, v]) => {
          const x = v as { count: number; total: string };
          return (
            <div key={label as string} className="card">
              <p className="text-sm text-muted">{label as string}</p>
              <p className="font-display text-3xl font-bold">€{Number(x.total).toFixed(2)}</p>
              <p className="text-sm text-muted">
                {x.count} {O.purchases.toLowerCase()}
              </p>
            </div>
          );
        })}
      </div>
      <section className="card overflow-x-auto">
        <table className="table">
          <tbody>
            {recent.map(({ p, m }) => (
              <tr key={p.id}>
                <td className="whitespace-nowrap text-muted">
                  {p.createdAt.toLocaleString(lang === "bg" ? "bg-BG" : "en-GB", { timeZone: "Europe/Sofia", dateStyle: "short", timeStyle: "short" })}
                </td>
                <td>
                  {m.firstName} {m.lastName}
                </td>
                <td className="text-muted">{p.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</td>
                <td className="text-right font-medium">€{p.total}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
