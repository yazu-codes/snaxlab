import Link from "next/link";
import { asc, desc, eq } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { formatDate, monthOf, nextMonth, sofiaNow } from "@/lib/dates";
import { liveAmount } from "@/lib/services";
import { ConfirmButton } from "@/components/ConfirmButton";
import { cancelSubscription, markPaid } from "../actions";

export default async function Payments({ searchParams }: { searchParams: Promise<{ month?: string; q?: string }> }) {
  await requireRole("OWNER");
  const { lang, d } = await getT();
  const O = d.owner;
  const sp = await searchParams;
  const thisMonth = monthOf(sofiaNow().date);
  const month = sp.month && /^\d{4}-\d{2}$/.test(sp.month) ? sp.month : thisMonth;
  const q = (sp.q ?? "").trim().toLowerCase();

  const rows = await db
    .select({ sub: s.subscriptions, child: s.members, parent: s.users })
    .from(s.subscriptions)
    .innerJoin(s.members, eq(s.members.id, s.subscriptions.memberId))
    .leftJoin(s.users, eq(s.users.id, s.members.parentId))
    .where(eq(s.subscriptions.month, month))
    .orderBy(desc(s.subscriptions.status), asc(s.members.lastName));
  const filtered = rows.filter(
    (r) =>
      r.sub.status !== "CANCELLED" &&
      (!q || `${r.child.firstName} ${r.child.lastName} ${r.parent?.email ?? ""}`.toLowerCase().includes(q)),
  );
  const amounts = await Promise.all(filtered.map((r) => liveAmount(r.sub)));
  const pendingTotal = filtered.reduce((a, r, i) => a + (r.sub.status === "PENDING" ? amounts[i] : 0), 0);
  const paidTotal = filtered.reduce((a, r) => a + (r.sub.status === "PAID" ? Number(r.sub.amount) : 0), 0);
  const monthName = (m: string) => formatDate(`${m}-01`, lang, { weekday: undefined, day: undefined, month: "long", year: "numeric" });

  return (
    <div className="space-y-6">
      <h1 className="h1">{O.paymentsTitle}</h1>
      <div className="flex flex-wrap items-center gap-2">
        {[thisMonth, nextMonth(thisMonth)].map((m) => (
          <Link key={m} href={`?month=${m}`} className={`btn-sm btn ${m === month ? "bg-ink text-white" : "btn-ghost"} cap`}>
            {monthName(m)}
          </Link>
        ))}
        <form className="ml-auto flex gap-2">
          <input type="hidden" name="month" value={month} />
          <input name="q" defaultValue={sp.q} placeholder={d.common.search} className="input w-48" />
        </form>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="card">
          <p className="text-sm text-muted">{O.pending}</p>
          <p className="font-display text-3xl font-bold">€{pendingTotal.toFixed(2)}</p>
        </div>
        <div className="card">
          <p className="text-sm text-muted">{O.paid}</p>
          <p className="font-display text-3xl font-bold">€{paidTotal.toFixed(2)}</p>
        </div>
      </div>
      <section className="card overflow-x-auto">
        <table className="table">
          <thead>
            <tr>
              <th>{O.child}</th>
              <th>{O.parent}</th>
              <th>{O.period}</th>
              <th>{d.child.amount}</th>
              <th>{d.common.status}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filtered.map((r, i) => (
              <tr key={r.sub.id}>
                <td>
                  {r.child.firstName} {r.child.lastName} <span className="text-muted">· {r.child.grade}</span>
                </td>
                <td className="text-muted">{r.parent?.email}</td>
                <td>
                  {formatDate(r.sub.startDate, lang)} – {formatDate(r.sub.endDate, lang)}
                </td>
                <td className="font-medium">€{(r.sub.status === "PENDING" ? amounts[i] : Number(r.sub.amount)).toFixed(2)}</td>
                <td>
                  {r.sub.status === "PAID" ? (
                    <span className="badge bg-green-100 text-green-800">{O.paid}</span>
                  ) : (
                    <span className="badge bg-amber-100 text-amber-800">{O.pending}</span>
                  )}
                </td>
                <td className="text-right whitespace-nowrap">
                  {r.sub.status === "PENDING" && (
                    <div className="flex justify-end gap-2">
                      <form action={markPaid.bind(null, r.sub.id)}>
                        <ConfirmButton
                          message={`${O.markPaid}: €${amounts[i].toFixed(2)} — ${r.child.firstName}?`}
                          className="btn-primary btn-sm"
                        >
                          {O.markPaid}
                        </ConfirmButton>
                      </form>
                      <form action={cancelSubscription.bind(null, r.sub.id)}>
                        <button className="btn-ghost btn-sm">{d.common.cancel}</button>
                      </form>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
