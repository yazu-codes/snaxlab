import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireRole } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { loc } from "@/lib/i18n";
import { formatDate, monthOf, nextMonth, sofiaNow } from "@/lib/dates";
import { liveAmount } from "@/lib/services";
import { ChildFields } from "@/components/ChildFields";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Flash } from "@/components/Flash";
import { SetPasswordForm } from "./SetPasswordForm";
import {
  addChildFor,
  createSubscription,
  deleteChild,
  deleteParent,
  deleteSubscription,
  regenerateCard,
  removeParentPassword,
  unlinkNfc,
  updateChild,
  updateParent,
  updateSubscription,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function ParentDetail({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string; error?: string }>;
}) {
  await requireRole("OWNER");
  const { id } = await params;
  const sp = await searchParams;
  const { lang, d } = await getT();
  const A = d.admin;

  const [parent] = await db.select().from(s.users).where(eq(s.users.id, id));
  if (!parent) notFound();

  const [kids, allergens, items, parents] = await Promise.all([
    db
      .select()
      .from(s.members)
      .where(and(eq(s.members.parentId, id), eq(s.members.type, "CHILD")))
      .orderBy(asc(s.members.firstName)),
    db.select().from(s.allergens).orderBy(asc(s.allergens.code)),
    db.select().from(s.menuItems).where(eq(s.menuItems.active, true)).orderBy(asc(s.menuItems.nameBg)),
    db.select({ id: s.users.id, email: s.users.email, name: s.users.name }).from(s.users).orderBy(asc(s.users.email)),
  ]);
  const kidIds = kids.map((k) => k.id);
  const [allergyLinks, favLinks, subs, meals, buys] = kidIds.length
    ? await Promise.all([
        db.select().from(s.memberAllergens).where(inArray(s.memberAllergens.memberId, kidIds)),
        db.select().from(s.memberFavoriteItems).where(inArray(s.memberFavoriteItems.memberId, kidIds)),
        db.select().from(s.subscriptions).where(inArray(s.subscriptions.memberId, kidIds)).orderBy(desc(s.subscriptions.startDate)),
        db
          .select({ o: s.mealOrders, item: s.menuItems })
          .from(s.mealOrders)
          .leftJoin(s.menuItems, eq(s.menuItems.id, s.mealOrders.menuItemId))
          .where(inArray(s.mealOrders.memberId, kidIds))
          .orderBy(desc(s.mealOrders.date))
          .limit(200),
        db.select().from(s.purchases).where(inArray(s.purchases.memberId, kidIds)).orderBy(desc(s.purchases.createdAt)).limit(100),
      ])
    : [[], [], [], [], []];
  const amounts = new Map(await Promise.all(subs.map(async (x) => [x.id, await liveAmount(x)] as const)));
  const thisMonth = monthOf(sofiaNow().date);
  const monthName = (m: string) => formatDate(`${m}-01`, lang, { weekday: undefined, day: undefined, month: "long", year: "numeric" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link href="/dashboard/owner/parents" className="text-sm text-muted hover:text-ink">
            ← {A.parentsTitle}
          </Link>
          <h1 className="h1 mt-1">{parent.name || parent.email}</h1>
          <p className="text-sm text-muted">
            {parent.email} · {parent.passwordHash ? A.passwordSet : A.noPassword}
          </p>
        </div>
        <Link href={`/dashboard/family?parent=${parent.id}`} className="btn-primary">
          {A.viewAsParent} →
        </Link>
      </div>

      {sp.saved && <Flash kind="ok">{A.saved}</Flash>}
      {sp.error === "taken" && <Flash kind="error">{A.emailTaken}</Flash>}
      {sp.error === "consent" && <Flash kind="error">{d.family.consentRequired}</Flash>}
      {sp.error === "submonth" && <Flash kind="error">{A.subExists}</Flash>}
      {sp.error === "self" && <Flash kind="error">✕</Flash>}

      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card">
          <h2 className="h2">{A.editParent}</h2>
          <form action={updateParent.bind(null, parent.id)} className="mt-3 space-y-3">
            <input name="email" type="email" required defaultValue={parent.email ?? ""} placeholder={A.email} className="input" />
            <div className="grid gap-3 sm:grid-cols-2">
              <input name="name" defaultValue={parent.name ?? ""} placeholder={A.name} className="input" maxLength={80} />
              <input name="phone" defaultValue={parent.phone ?? ""} placeholder={A.phone} className="input" maxLength={40} />
            </div>
            <select name="lang" defaultValue={parent.lang} className="input">
              <option value="bg">Български</option>
              <option value="en">English</option>
            </select>
            <button className="btn-primary btn-sm">{d.common.save}</button>
          </form>
        </section>

        <section className="card space-y-3">
          <h2 className="h2">{d.login.password}</h2>
          <SetPasswordForm parentId={parent.id} d={d} />
          {parent.passwordHash && (
            <form action={removeParentPassword.bind(null, parent.id)}>
              <button className="text-xs text-muted underline">{A.removePassword}</button>
            </form>
          )}
          <form action={deleteParent.bind(null, parent.id)} className="border-t border-line pt-3">
            <ConfirmButton message={A.deleteParentConfirm} className="text-xs text-red-700 underline">
              {A.deleteParent}
            </ConfirmButton>
          </form>
        </section>
      </div>

      <h2 className="h2 pt-2">
        {A.kids} · {kids.length}
      </h2>

      {kids.map((k) => {
        const mineSubs = subs.filter((x) => x.memberId === k.id);
        const mineMeals = meals.filter((m) => m.o.memberId === k.id).slice(0, 10);
        const mineBuys = buys.filter((b) => b.memberId === k.id).slice(0, 5);
        return (
          <section key={k.id} id={`child-${k.id}`} className={`card space-y-5 ${k.active ? "" : "opacity-70"}`}>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="text-lg font-semibold">
                  {k.firstName} {k.lastName} <span className="text-sm font-normal text-muted">· {d.common.grade} {k.grade}</span>
                </p>
                <p className="font-mono text-xs text-muted">
                  {k.cardCode} · NFC {k.nfcUid ?? "—"}
                </p>
              </div>
              <Link href={`/dashboard/family/${k.id}`} className="btn-ghost btn-sm">
                {A.meals} →
              </Link>
            </div>

            {/* Child details */}
            <form action={updateChild.bind(null, k.id)} className="space-y-3">
              <ChildFields
                d={d}
                lang={lang}
                allergens={allergens}
                items={items}
                child={k}
                selectedAllergens={allergyLinks.filter((l) => l.memberId === k.id).map((l) => l.allergenId)}
                selectedFavorites={favLinks.filter((l) => l.memberId === k.id).map((l) => l.menuItemId)}
              />
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-64 flex-1">
                  <label className="label">{A.moveTo}</label>
                  <select name="parentId" defaultValue={parent.id} className="input">
                    {parents.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.email}
                        {p.name ? ` (${p.name})` : ""}
                      </option>
                    ))}
                  </select>
                </div>
                <label className="flex items-center gap-2 pb-2 text-sm">
                  <input type="checkbox" name="active" defaultChecked={k.active} />
                  {A.active}
                </label>
                <button className="btn-primary btn-sm">{d.common.save}</button>
              </div>
            </form>

            {/* Card */}
            <div className="flex flex-wrap gap-3 border-t border-line pt-4 text-sm">
              <span className="font-medium">{A.card}:</span>
              <form action={regenerateCard.bind(null, k.id)}>
                <ConfirmButton message={A.newCardConfirm} className="text-xs underline">
                  {A.newCard}
                </ConfirmButton>
              </form>
              {k.nfcUid && (
                <form action={unlinkNfc.bind(null, k.id)}>
                  <button className="text-xs underline">{A.unlinkNfc}</button>
                </form>
              )}
            </div>

            {/* Subscriptions */}
            <div className="border-t border-line pt-4">
              <p className="font-medium">{A.subscriptions}</p>
              <div className="mt-2 space-y-2">
                {mineSubs.map((x) => (
                  <form
                    key={x.id}
                    action={updateSubscription.bind(null, x.id)}
                    className="flex flex-wrap items-end gap-2 rounded-xl bg-cream p-3 text-sm"
                  >
                    <span className="cap w-32 font-medium">{monthName(x.month)}</span>
                    <label>
                      <span className="label">{A.start}</span>
                      <input type="date" name="start" defaultValue={x.startDate} className="input w-auto" />
                    </label>
                    <label>
                      <span className="label">{A.end}</span>
                      <input type="date" name="end" defaultValue={x.endDate} className="input w-auto" />
                    </label>
                    <label>
                      <span className="label">{A.amount}</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        name="amount"
                        defaultValue={(x.status === "PENDING" ? amounts.get(x.id) ?? Number(x.amount) : Number(x.amount)).toFixed(2)}
                        className="input w-28"
                      />
                    </label>
                    <label>
                      <span className="label">{A.status}</span>
                      <select name="status" defaultValue={x.status} className="input w-auto">
                        <option value="PENDING">{d.owner.pending}</option>
                        <option value="PAID">{d.owner.paid}</option>
                        <option value="CANCELLED">{d.common.cancel}</option>
                      </select>
                    </label>
                    <button className="btn-ghost btn-sm">{d.common.save}</button>
                    <button formAction={deleteSubscription.bind(null, x.id)} className="btn-ghost btn-sm text-red-700">
                      {d.common.delete}
                    </button>
                  </form>
                ))}
              </div>
              <form action={createSubscription.bind(null, k.id)} className="mt-3 flex flex-wrap items-end gap-2 text-sm">
                <label>
                  <span className="label">{A.month}</span>
                  <select name="month" className="input w-auto" defaultValue={thisMonth}>
                    {[thisMonth, nextMonth(thisMonth), nextMonth(nextMonth(thisMonth))].map((m) => (
                      <option key={m} value={m}>
                        {monthName(m)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="label">{A.start}</span>
                  <input type="date" name="start" className="input w-auto" />
                </label>
                <label>
                  <span className="label">{A.end}</span>
                  <input type="date" name="end" className="input w-auto" />
                </label>
                <label>
                  <span className="label">{A.amount}</span>
                  <input type="number" step="0.01" min="0" name="amount" className="input w-28" />
                </label>
                <label>
                  <span className="label">{A.status}</span>
                  <select name="status" defaultValue="PAID" className="input w-auto">
                    <option value="PAID">{d.owner.paid}</option>
                    <option value="PENDING">{d.owner.pending}</option>
                  </select>
                </label>
                <button className="btn-primary btn-sm">{A.newSubscription}</button>
              </form>
              <p className="mt-1 text-xs text-muted">{A.quoteHint}</p>
            </div>

            {/* History */}
            <div className="grid gap-4 border-t border-line pt-4 md:grid-cols-2">
              <div>
                <p className="font-medium">{A.history}</p>
                {mineMeals.length === 0 ? (
                  <p className="text-sm text-muted">{A.none}</p>
                ) : (
                  <table className="table mt-1">
                    <tbody>
                      {mineMeals.map(({ o, item }) => (
                        <tr key={o.id}>
                          <td className="whitespace-nowrap">{formatDate(o.date, lang)}</td>
                          <td>{item ? loc(item, "name", lang) : "—"}</td>
                          <td className="text-muted">
                            {o.status === "COLLECTED" ? d.child.collected : o.status === "SKIPPED" ? d.child.skipped.split(" —")[0] : o.source === "DEFAULT" ? d.child.defaultMeal : d.child.chosen}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
              <div>
                <p className="font-medium">{A.purchases}</p>
                {mineBuys.length === 0 ? (
                  <p className="text-sm text-muted">{A.none}</p>
                ) : (
                  <table className="table mt-1">
                    <tbody>
                      {mineBuys.map((b) => (
                        <tr key={b.id}>
                          <td className="whitespace-nowrap">
                            {b.createdAt.toLocaleDateString(lang === "bg" ? "bg-BG" : "en-GB", { timeZone: "Europe/Sofia" })}
                          </td>
                          <td className="text-muted">{b.items.map((i) => `${i.qty}× ${i.name}`).join(", ")}</td>
                          <td className="text-right">€{b.total}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>

            <form action={deleteChild.bind(null, k.id)} className="border-t border-line pt-3">
              <ConfirmButton message={A.deleteChildConfirm} className="text-xs text-red-700 underline">
                {A.deleteChild}
              </ConfirmButton>
            </form>
          </section>
        );
      })}

      <section className="card">
        <h2 className="h2">{A.addChild}</h2>
        <form action={addChildFor.bind(null, parent.id)} className="mt-3 space-y-3">
          <ChildFields d={d} lang={lang} allergens={allergens} items={items} />
          <button className="btn-primary">{d.common.add}</button>
        </form>
      </section>
    </div>
  );
}
