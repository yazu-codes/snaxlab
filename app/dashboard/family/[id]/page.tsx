import Link from "next/link";
import { and, asc, desc, eq, gte, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireOwnChild } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { loc } from "@/lib/i18n";
import {
  type ISODate,
  formatDate,
  isBeforeCutoff,
  monthOf,
  nextMonth,
  schoolDaysBetween,
  sofiaNow,
} from "@/lib/dates";
import {
  getClosedSet,
  getSafeMenu,
  getSettings,
  liveAmount,
  memberAllergenIds,
  memberFavoriteIds,
  memberSubscriptions,
  quoteForMonth,
} from "@/lib/services";
import { AllergenPicker } from "@/components/AllergenPicker";
import { Flash } from "@/components/Flash";
import { QR } from "@/components/QR";
import { ConfirmButton } from "@/components/ConfirmButton";
import { pickMeal, removeChild, skip, subscribe, updateAllergies, updatePreferences } from "../actions";

const status0 = (o: { order: { status: string } } | undefined) => o?.order.status;

export default async function ChildPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const { id } = await params;
  const { error } = await searchParams;
  const { child, user } = await requireOwnChild(id);
  const isOwner = user.role === "OWNER";
  const { lang, d } = await getT();
  const C = d.child;

  const [settings, closed, subs, allergens, mine, favs, items] = await Promise.all([
    getSettings(),
    getClosedSet(),
    memberSubscriptions(child.id),
    db.select().from(s.allergens).orderBy(asc(s.allergens.code)),
    memberAllergenIds(child.id),
    memberFavoriteIds(child.id),
    db.select().from(s.menuItems).where(eq(s.menuItems.active, true)).orderBy(asc(s.menuItems.nameBg)),
  ]);
  const today = sofiaNow().date;
  const live = subs.filter((x) => x.status !== "CANCELLED");
  const paid = live.filter((x) => x.status === "PAID");
  const pending = live.filter((x) => x.status === "PENDING");

  // Upcoming covered school days (today + next 10).
  const horizon = schoolDaysBetween(today, paid.length ? paid[paid.length - 1].endDate : today, closed).slice(0, 6);
  const covered = horizon.filter((day) => paid.some((p) => p.startDate <= day && p.endDate >= day));
  const orders = covered.length
    ? await db
        .select({ order: s.mealOrders, item: s.menuItems })
        .from(s.mealOrders)
        .leftJoin(s.menuItems, eq(s.menuItems.id, s.mealOrders.menuItemId))
        .where(and(eq(s.mealOrders.memberId, child.id), inArray(s.mealOrders.date, covered)))
    : [];
  const orderBy = new Map(orders.map((o) => [o.order.date, o]));
  const menus = new Map<ISODate, Awaited<ReturnType<typeof getSafeMenu>>>();
  await Promise.all(covered.map(async (day) => menus.set(day, await getSafeMenu(day, child.id))));

  // Months the parent can subscribe to: this month (pro-rated) and next.
  const thisMonth = monthOf(today);
  const offerMonths = [thisMonth, nextMonth(thisMonth)].filter((m) => !live.some((x) => x.month === m));
  const quotes = (await Promise.all(offerMonths.map(async (m) => ({ m, q: await quoteForMonth(m) })))).filter((x) => x.q);
  const pendingAmounts = await Promise.all(pending.map(liveAmount));

  const history = await db
    .select({ order: s.mealOrders, item: s.menuItems })
    .from(s.mealOrders)
    .leftJoin(s.menuItems, eq(s.menuItems.id, s.mealOrders.menuItemId))
    .where(and(eq(s.mealOrders.memberId, child.id), gte(s.mealOrders.date, "2000-01-01")))
    .orderBy(desc(s.mealOrders.date))
    .limit(15);
  const pastHistory = history.filter((h) => h.order.date < today);

  const errorText = error && error !== "consent" ? C.errors[error as keyof typeof C.errors] : null;
  const monthName = (m: string) => formatDate(`${m}-01`, lang, { weekday: undefined, day: undefined, month: "long", year: "numeric" });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            href={isOwner && child.parentId ? `/dashboard/owner/parents/${child.parentId}` : "/dashboard/family"}
            className="text-sm text-muted hover:text-ink"
          >
            ← {d.common.back}
          </Link>
          <h1 className="h1 mt-1">
            {child.firstName} {child.lastName}
          </h1>
          <p className="text-sm text-muted">
            {d.common.grade} {child.grade}
          </p>
        </div>
      </div>
      {errorText && <Flash kind="error">{errorText}</Flash>}
      {isOwner && <Flash>{d.admin.ownerOverride}</Flash>}
      {error === "consent" && <Flash kind="error">{d.family.consentRequired}</Flash>}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* Upcoming meals */}
          <section className="card">
            <div className="flex items-baseline justify-between">
              <h2 className="h2">{C.upcoming}</h2>
              <span className="text-xs text-muted">{C.deadline}</span>
            </div>
            {covered.length === 0 ? (
              <p className="mt-3 text-sm text-muted">{d.family.noSub}</p>
            ) : (
              <ul className="mt-4 divide-y divide-line">
                {covered.map((day) => {
                  const o = orderBy.get(day);
                  const editable = isOwner ? status0(orderBy.get(day)) !== "COLLECTED" : isBeforeCutoff(day, settings.cutoffHour);
                  const menu = menus.get(day) ?? [];
                  const status = o?.order.status;
                  return (
                    <li key={day} className="py-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-medium cap">{formatDate(day, lang, { weekday: "long" })}</p>
                        {status === "SKIPPED" ? (
                          <span className="badge bg-cream text-muted">{C.skipped}</span>
                        ) : status === "COLLECTED" ? (
                          <span className="badge bg-green-100 text-green-800">{C.collected}</span>
                        ) : !editable ? (
                          <span className="badge bg-cream text-muted">{C.locked}</span>
                        ) : null}
                      </div>
                      {status !== "SKIPPED" && (
                        <>
                          {menu.length === 0 ? (
                            <p className="mt-2 text-sm text-muted">{C.noMenu}</p>
                          ) : (
                            <div className="mt-3 grid gap-2 sm:grid-cols-2">
                              {menu.map((m) => {
                                const isChosen = o?.order.menuItemId === m.id;
                                return (
                                  <form key={m.id} action={pickMeal.bind(null, child.id, day, m.id)}>
                                    <button
                                      disabled={!editable || isChosen}
                                      className={`w-full rounded-xl border px-3 py-2 text-left text-sm transition ${
                                        isChosen ? "border-brand bg-brand/10" : "border-line bg-white hover:border-ink/30"
                                      } disabled:cursor-default`}
                                    >
                                      <span className="font-medium">{loc(m, "name", lang)}</span>
                                      {m.kind === "COMBO" && <span className="ml-1 text-xs text-muted">(combo)</span>}
                                      <span className="block text-xs text-muted">
                                        {isChosen ? (o?.order.source === "DEFAULT" ? C.defaultMeal : C.chosen) : m.isDefault ? C.defaultMeal : ""}
                                      </span>
                                    </button>
                                  </form>
                                );
                              })}
                            </div>
                          )}
                          {editable && (
                            <form action={skip.bind(null, child.id, day)} className="mt-2">
                              <button className="text-xs text-muted underline hover:text-ink">{C.skip}</button>
                            </form>
                          )}
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Subscription */}
          <section className="card">
            <h2 className="h2">{C.subscription}</h2>
            <ul className="mt-3 space-y-2 text-sm">
              {live
                .filter((x) => x.endDate >= today)
                .map((x, i) => (
                  <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3 py-2">
                    <span className="cap">
                      {monthName(x.month)} · {formatDate(x.startDate, lang)} – {formatDate(x.endDate, lang)}
                    </span>
                    {x.status === "PAID" ? (
                      <span className="badge bg-green-100 text-green-800">{d.owner.paid}</span>
                    ) : (
                      <span className="badge bg-amber-100 text-amber-800">
                        {d.family.pendingPay} · €{pendingAmounts[pending.indexOf(x)]?.toFixed(2) ?? x.amount}
                      </span>
                    )}
                  </li>
                ))}
            </ul>
            {pending.length > 0 && <p className="mt-3 text-sm text-muted">{C.payInShop}</p>}
            {quotes.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-3">
                {quotes.map(({ m, q }) => (
                  <form key={m} action={subscribe.bind(null, child.id, m)}>
                    <button className="btn-primary">
                      <span className="cap">
                        {C.subscribeMonth} {monthName(m)}
                      </span>
                      <span className="opacity-80">
                        · {q!.days} {C.schoolDays} · €{q!.amount.toFixed(2)}
                      </span>
                    </button>
                  </form>
                ))}
              </div>
            )}
          </section>

          {pastHistory.length > 0 && (
            <section className="card">
              <h2 className="h2">{C.history}</h2>
              <table className="table mt-3">
                <tbody>
                  {pastHistory.map((h) => (
                    <tr key={h.order.id}>
                      <td>{formatDate(h.order.date, lang)}</td>
                      <td>{h.item ? loc(h.item, "name", lang) : "—"}</td>
                      <td className="text-muted">
                        {h.order.status === "COLLECTED" ? C.collected : h.order.status === "SKIPPED" ? C.skipped : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </div>

        <div className="space-y-6">
          <section className="card text-center">
            <h2 className="h2">{C.card}</h2>
            <div className="mt-3 flex justify-center">
              <QR value={child.cardCode} />
            </div>
            <p className="mt-2 font-mono text-sm">{child.cardCode}</p>
            <p className="mt-2 text-xs text-muted">{C.cardHint}</p>
            <p className="mt-3 text-xs">
              {child.nfcUid ? (
                <span className="badge bg-green-100 text-green-800">{C.nfcLinked}</span>
              ) : (
                <span className="badge bg-cream text-muted">{C.nfcNotLinked}</span>
              )}
            </p>
          </section>

          <section className="card">
            <h2 className="h2">{d.admin.prefsTitle}</h2>
            <form action={updatePreferences.bind(null, child.id)} className="mt-3 space-y-3">
              <textarea
                name="preferences"
                rows={2}
                maxLength={500}
                defaultValue={child.preferences}
                placeholder={d.admin.preferencesHint}
                className="input"
              />
              <p className="text-xs text-muted">{d.admin.favorites}</p>
              <div className="flex flex-wrap gap-2">
                {items.map((it) => (
                  <label
                    key={it.id}
                    className="flex cursor-pointer items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1 text-xs has-[:checked]:border-brand has-[:checked]:bg-brand/10"
                  >
                    <input type="checkbox" name="favorite" value={it.id} defaultChecked={favs.includes(it.id)} />
                    {loc(it, "name", lang)}
                  </label>
                ))}
              </div>
              <button className="btn-ghost btn-sm">{d.common.save}</button>
            </form>
          </section>

          <section className="card">
            <h2 className="h2">{C.editAllergies}</h2>
            <form action={updateAllergies.bind(null, child.id)} className="mt-3 space-y-3">
              <AllergenPicker all={allergens} selected={mine} lang={lang} />
              <label className="flex items-start gap-2 text-xs text-muted">
                <input type="checkbox" name="consent" defaultChecked={Boolean(child.allergyConsentAt)} className="mt-0.5" />
                {d.family.consent}
              </label>
              <button className="btn-ghost btn-sm">{d.common.save}</button>
            </form>
          </section>

          <form action={removeChild.bind(null, child.id)}>
            <ConfirmButton message={C.removeConfirm} className="text-xs text-red-700 underline">
              {C.removeChild}
            </ConfirmButton>
          </form>
        </div>
      </div>
    </div>
  );
}

