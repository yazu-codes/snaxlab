import Link from "next/link";
import { and, asc, desc, eq, lt } from "drizzle-orm";
import { db, schema as s } from "@/db";
import { requireOwnChild } from "@/lib/guard";
import { getT } from "@/lib/lang";
import { fill, loc, type Dict, type Lang } from "@/lib/i18n";
import { formatDate } from "@/lib/dates";
import { capitalise, dayInSentence, dayLabel, deadlineDay } from "@/lib/dayLabel";
import { childOverview, type DayView } from "@/lib/parentView";
import { memberAllergenIds, memberFavoriteIds, memberSubscriptions } from "@/lib/services";
import { AllergenPicker } from "@/components/AllergenPicker";
import { ConfirmButton } from "@/components/ConfirmButton";
import { Flash } from "@/components/Flash";
import { QR } from "@/components/QR";
import { ScrollSelected } from "@/components/ScrollSelected";
import { pickMeal, removeChild, skip, subscribe, updateAllergies, updatePreferences } from "../actions";

export const dynamic = "force-dynamic";

const monthName = (m: string, lang: Lang) =>
  formatDate(`${m}-01`, lang, { weekday: undefined, day: undefined, month: "long" });

/** Day chip: short date + one clear mark. */
function Chip({ v, selected, today, lang, d, href }: { v: DayView; selected: boolean; today: string; lang: Lang; d: Dict; href: string }) {
  const mark =
    v.state === "needs"
      ? { t: "!", c: "bg-red-600 text-white" }
      : v.state === "skipped"
        ? { t: "—", c: "bg-line text-muted" }
        : v.state === "nomenu" || v.state === "locked"
          ? { t: "·", c: "bg-line text-muted" }
          : { t: "✓", c: "bg-green-600 text-white" };
  return (
    <Link
      href={href}
      aria-current={selected ? "date" : undefined}
      className={`flex min-w-20 flex-col items-center gap-1 rounded-2xl border-2 px-3 py-2 text-sm ${
        selected ? "border-brand bg-brand/10" : "border-line bg-white"
      }`}
    >
      <span className="cap whitespace-nowrap font-medium">{dayLabel(v.date, today, lang, d, true)}</span>
      <span className={`flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${mark.c}`}>{mark.t}</span>
    </Link>
  );
}

export default async function ChildPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ day?: string; error?: string; saved?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { child, user } = await requireOwnChild(id);
  const isOwner = user.role === "OWNER";
  const { lang, d } = await getT();
  const P = d.parent;

  const ov = await childOverview(child);
  // Owners may change any day that hasn't been collected.
  const days = isOwner ? ov.days.map((v) => ({ ...v, editable: v.state !== "collected" })) : ov.days;
  const selected =
    days.find((v) => v.date === sp.day) ?? days.find((v) => v.editable && v.state === "needs") ?? days.find((v) => v.editable) ?? days[0] ?? null;
  const href = (date: string) => `/dashboard/family/${child.id}?day=${date}`;
  const label = (date: string) => dayLabel(date, ov.today, lang, d);

  const [allergens, mine, favs, items, subs, history] = await Promise.all([
    db.select().from(s.allergens).orderBy(asc(s.allergens.code)),
    memberAllergenIds(child.id),
    memberFavoriteIds(child.id),
    db.select().from(s.menuItems).where(eq(s.menuItems.active, true)).orderBy(asc(s.menuItems.nameBg)),
    memberSubscriptions(child.id),
    db
      .select({ o: s.mealOrders, item: s.menuItems })
      .from(s.mealOrders)
      .leftJoin(s.menuItems, eq(s.menuItems.id, s.mealOrders.menuItemId))
      .where(and(eq(s.mealOrders.memberId, child.id), lt(s.mealOrders.date, ov.today)))
      .orderBy(desc(s.mealOrders.date))
      .limit(10),
  ]);

  const errorText = sp.error && sp.error !== "consent" ? d.child.errors[sp.error as keyof typeof d.child.errors] : null;
  const savedDay = sp.saved ? days.find((v) => v.date === sp.saved) : null;

  return (
    <div className="space-y-5">
      <div>
        <Link
          href={isOwner && child.parentId ? `/dashboard/owner/parents/${child.parentId}` : "/dashboard/family"}
          className="text-sm text-muted hover:text-ink"
        >
          ← {isOwner ? d.admin.editParent : P.back}
        </Link>
        <h1 className="h1 mt-1">
          {child.firstName} <span className="text-base font-normal text-muted">{child.lastName}</span>
        </h1>
      </div>

      {errorText && <Flash kind="error">{errorText}</Flash>}
      {sp.error === "consent" && <Flash kind="error">{d.family.consentRequired}</Flash>}
      {savedDay?.item && (
        <Flash kind="ok">
          {P.saved} {capitalise(label(savedDay.date))}: {loc(savedDay.item, "name", lang)}
        </Flash>
      )}
      {isOwner && <Flash>{d.admin.ownerOverride}</Flash>}

      {ov.pending && (
        <div className="rounded-2xl bg-amber-50 p-4 text-lg font-semibold text-amber-900">
          {fill(P.pay, { amount: `€${ov.pending.amount.toFixed(2)}` })}
        </div>
      )}
      {!ov.hasCoverage && !ov.pending && (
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
      )}

      {days.length > 0 && (
        <nav id="day-chips" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          {days.map((v) => (
            <Chip key={v.date} v={v} selected={v.date === selected?.date} today={ov.today} lang={lang} d={d} href={href(v.date)} />
          ))}
          <ScrollSelected containerId="day-chips" />
        </nav>
      )}

      {selected && (
        <section className="card space-y-4">
          <div>
            <h2 className="text-xl font-semibold">{capitalise(formatDate(selected.date, lang, { weekday: "long", day: "numeric", month: "long" }))}</h2>
            {selected.editable && selected.state !== "skipped" && !isOwner && (
              <p className="mt-1 text-sm text-muted">
                {fill(P.deadline, { time: `${selected.deadline.hour}:00`, day: deadlineDay(selected.deadline.date, ov.today, lang, d) })}
              </p>
            )}
          </div>

          {selected.state === "skipped" ? (
            <p className="rounded-xl bg-cream p-3">{P.skipped}</p>
          ) : selected.state === "nomenu" ? (
            <p className="rounded-xl bg-cream p-3">{P.noMenu}</p>
          ) : selected.editable ? (
            <>
              <div className="grid gap-2">
                {selected.menu.map((m) => {
                  const chosen = selected.order?.menuItemId === m.id;
                  return (
                    <form key={m.id} action={pickMeal.bind(null, child.id, selected.date, m.id)}>
                      <button
                        disabled={chosen}
                        className={`flex w-full items-center justify-between gap-3 rounded-2xl border-2 px-4 py-4 text-left transition ${
                          chosen ? "border-green-600 bg-green-50" : "border-line bg-white active:scale-[0.99] hover:border-ink/30"
                        }`}
                      >
                        <span>
                          <span className="block text-lg font-medium">{loc(m, "name", lang)}</span>
                          {loc(m, "description", lang) && <span className="block text-sm text-muted">{loc(m, "description", lang)}</span>}
                        </span>
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-lg ${
                            chosen ? "border-green-600 bg-green-600 text-white" : "border-line"
                          }`}
                          aria-hidden
                        >
                          {chosen ? "✓" : ""}
                        </span>
                      </button>
                    </form>
                  );
                })}
              </div>
              {selected.state === "needs" && selected.fallback && (
                <p className="text-sm text-muted">
                  {fill(P.fallback, { name: child.firstName, meal: loc(selected.fallback, "name", lang) })}
                </p>
              )}
              <form action={skip.bind(null, child.id, selected.date)} className="border-t border-line pt-3 text-center">
                <ConfirmButton message={P.skipConfirm} className="text-sm text-muted underline">
                  {fill(P.skip, { name: child.firstName })}
                </ConfirmButton>
              </form>
            </>
          ) : (
            <div className="rounded-xl bg-cream p-4">
              <p className="text-lg font-semibold">{selected.item ? loc(selected.item, "name", lang) : "—"}</p>
              <p className="text-sm text-muted">{selected.state === "collected" ? P.collected : P.locked}</p>
            </div>
          )}
        </section>
      )}

      {ov.paidUntil && (
        <p className="text-center text-sm text-muted">{fill(P.paidUntil, { date: formatDate(ov.paidUntil, lang, { weekday: undefined }) })}</p>
      )}

      {/* Everything else, folded away */}
      <div className="space-y-3">
        <details className="card">
          <summary className="cursor-pointer font-semibold">{P.card}</summary>
          <div className="mt-3 flex flex-col items-center text-center">
            <QR value={child.cardCode} />
            <p className="mt-2 font-mono text-sm">{child.cardCode}</p>
            <p className="mt-1 text-sm text-muted">{P.cardHint}</p>
          </div>
        </details>

        <details className="card" open={sp.error === "consent"}>
          <summary className="cursor-pointer font-semibold">{P.allergies}</summary>
          <form action={updateAllergies.bind(null, child.id)} className="mt-3 space-y-3">
            <label className="label">{d.family.allergies}</label>
            <AllergenPicker all={allergens} selected={mine} lang={lang} />
            <label className="flex items-start gap-2 text-xs text-muted">
              <input type="checkbox" name="consent" defaultChecked={Boolean(child.allergyConsentAt)} className="mt-0.5" />
              {d.family.consent}
            </label>
            <button className="btn-ghost btn-sm">{d.common.save}</button>
          </form>
          <form action={updatePreferences.bind(null, child.id)} className="mt-5 space-y-3 border-t border-line pt-4">
            <label className="label">{d.admin.preferences}</label>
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
        </details>

        <details className="card">
          <summary className="cursor-pointer font-semibold">{P.subscription}</summary>
          <ul className="mt-3 space-y-2 text-sm">
            {subs
              .filter((x) => x.status !== "CANCELLED" && x.endDate >= ov.today)
              .map((x) => (
                <li key={x.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-cream px-3 py-2">
                  <span className="cap">
                    {monthName(x.month, lang)}: {formatDate(x.startDate, lang, { weekday: undefined })} – {formatDate(x.endDate, lang, { weekday: undefined })}
                  </span>
                  <span className={`badge ${x.status === "PAID" ? "bg-green-100 text-green-800" : "bg-amber-100 text-amber-800"}`}>
                    {x.status === "PAID" ? d.owner.paid : d.family.pendingPay}
                  </span>
                </li>
              ))}
          </ul>
          {ov.offer && (
            <form action={subscribe.bind(null, child.id, ov.offer.month)} className="mt-3">
              <button className="btn-ghost w-full">
                {fill(ov.hasCoverage ? P.renew : P.subscribe, { month: monthName(ov.offer.month, lang), amount: `€${ov.offer.amount.toFixed(2)}` })}
              </button>
            </form>
          )}
        </details>

        {history.length > 0 && (
          <details className="card">
            <summary className="cursor-pointer font-semibold">{P.history}</summary>
            <ul className="mt-3 divide-y divide-line text-sm">
              {history.map(({ o, item }) => (
                <li key={o.id} className="flex justify-between gap-3 py-2">
                  <span className="cap text-muted">{formatDate(o.date, lang)}</span>
                  <span>{o.status === "SKIPPED" ? "—" : item ? loc(item, "name", lang) : "—"}</span>
                </li>
              ))}
            </ul>
          </details>
        )}

        <form action={removeChild.bind(null, child.id)} className="pt-2 text-center">
          <ConfirmButton message={d.child.removeConfirm} className="text-xs text-red-700 underline">
            {P.remove}
          </ConfirmButton>
        </form>
      </div>
    </div>
  );
}
