import { asc, eq, ilike, or, and } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { setMemberActive } from "../actions";

export default async function Members({ searchParams }: { searchParams: Promise<{ q?: string; type?: string }> }) {
  await requireRole("OWNER");
  const { d } = await getT();
  const O = d.owner;
  const sp = await searchParams;
  const type = sp.type === "ADULT" ? "ADULT" : "CHILD";
  const term = `%${(sp.q ?? "").trim()}%`;
  const rows = await db
    .select({ m: s.members, parent: s.users })
    .from(s.members)
    .leftJoin(s.users, eq(s.users.id, s.members.parentId))
    .where(
      and(
        eq(s.members.type, type),
        or(ilike(s.members.firstName, term), ilike(s.members.lastName, term), ilike(s.members.cardCode, term)),
      ),
    )
    .orderBy(asc(s.members.grade), asc(s.members.lastName))
    .limit(300);
  return (
    <div className="space-y-6">
      <h1 className="h1">{O.membersTitle}</h1>
      <form className="flex flex-wrap gap-2">
        <select name="type" defaultValue={type} className="input w-auto">
          <option value="CHILD">{O.children}</option>
          <option value="ADULT">{O.adults}</option>
        </select>
        <input name="q" defaultValue={sp.q} placeholder={d.common.search} className="input w-64" />
        <button className="btn-ghost">{d.common.search}</button>
      </form>
      <section className="card overflow-x-auto">
        <p className="mb-2 text-sm text-muted">{rows.length}</p>
        <table className="table">
          <thead>
            <tr>
              <th>{d.common.name}</th>
              {type === "CHILD" && <th>{d.common.grade}</th>}
              <th>{type === "CHILD" ? O.parent : d.counter.contact}</th>
              <th>Card</th>
              <th>NFC</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map(({ m, parent }) => (
              <tr key={m.id} className={m.active ? "" : "opacity-50"}>
                <td>
                  {m.firstName} {m.lastName}
                </td>
                {type === "CHILD" && <td>{m.grade}</td>}
                <td className="text-muted">{type === "CHILD" ? parent?.email : m.contact}</td>
                <td className="font-mono text-xs">{m.cardCode}</td>
                <td>{m.nfcUid ? "✓" : "—"}</td>
                <td className="text-right">
                  <form action={setMemberActive.bind(null, m.id, !m.active)}>
                    <button className="btn-ghost btn-sm">{m.active ? O.inactive : O.active}</button>
                  </form>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}
