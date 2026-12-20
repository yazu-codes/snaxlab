import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema as s } from "@/db";
import {
  type ISODate,
  addDays,
  firstEditableDate,
  isBeforeCutoff,
  monthOf,
  nextMonth,
  schoolDaysBetween,
  sofiaNow,
} from "./dates";
import { getClosedSet, getSafeMenu, getSettings, liveAmount, memberFavoriteIds, memberSubscriptions, quoteForMonth } from "./services";

type Member = typeof s.members.$inferSelect;
type Order = typeof s.mealOrders.$inferSelect;
type Item = typeof s.menuItems.$inferSelect;

export type DayState = "chosen" | "default" | "needs" | "skipped" | "collected" | "locked" | "nomenu";

export type DayView = {
  date: ISODate;
  editable: boolean;
  /** Date and hour until which this day can be changed. */
  deadline: { date: ISODate; hour: number };
  order: Order | null;
  item: Item | null;
  /** What the child gets if nobody chooses (favourite → default → first safe). */
  fallback: { id: string; nameBg: string; nameEn: string } | null;
  menu: Awaited<ReturnType<typeof getSafeMenu>>;
  state: DayState;
};

export type Offer = { month: string; amount: number; days: number };

export type ChildOverview = {
  child: Member;
  today: ISODate;
  cutoffHour: number;
  days: DayView[];
  todayView: DayView | null;
  /** First day that can still be changed. */
  next: DayView | null;
  /** First editable day where nothing is chosen yet. */
  needsChoice: DayView | null;
  paidUntil: ISODate | null;
  pending: { id: string; month: string; amount: number } | null;
  /** Subscribe / renew offer, when one makes sense. */
  offer: Offer | null;
  hasCoverage: boolean;
};

/** Everything a parent needs to know about one child, in one place. */
export async function childOverview(child: Member, horizon = 10): Promise<ChildOverview> {
  const [settings, closed, subs, favs] = await Promise.all([
    getSettings(),
    getClosedSet(),
    memberSubscriptions(child.id),
    memberFavoriteIds(child.id),
  ]);
  const today = sofiaNow().date;
  const live = subs.filter((x) => x.status !== "CANCELLED");
  const paid = live.filter((x) => x.status === "PAID" && x.endDate >= today);
  const pendingSub = live.find((x) => x.status === "PENDING" && x.endDate >= today) ?? null;
  const covered = (d: ISODate) => paid.some((p) => p.startDate <= d && p.endDate >= d);
  const lastEnd = paid.map((p) => p.endDate).sort().at(-1) ?? null;

  const dates = lastEnd ? schoolDaysBetween(today, lastEnd, closed).filter(covered).slice(0, horizon) : [];
  const orders = dates.length
    ? await db
        .select({ o: s.mealOrders, item: s.menuItems })
        .from(s.mealOrders)
        .leftJoin(s.menuItems, eq(s.menuItems.id, s.mealOrders.menuItemId))
        .where(and(eq(s.mealOrders.memberId, child.id), inArray(s.mealOrders.date, dates)))
    : [];
  const byDate = new Map(orders.map((r) => [r.o.date, r]));

  const days: DayView[] = await Promise.all(
    dates.map(async (date) => {
      const menu = await getSafeMenu(date, child.id);
      const r = byDate.get(date);
      const editable = isBeforeCutoff(date, settings.cutoffHour) && r?.o.status !== "COLLECTED";
      const fallback = menu.find((m) => favs.includes(m.id)) ?? menu.find((m) => m.isDefault) ?? menu[0] ?? null;
      let state: DayState;
      if (r?.o.status === "COLLECTED") state = "collected";
      else if (r?.o.status === "SKIPPED") state = "skipped";
      else if (r && r.o.source === "CHOSEN") state = "chosen";
      else if (r) state = "default";
      else if (menu.length === 0) state = "nomenu";
      else if (!editable) state = "locked";
      else state = "needs";
      return {
        date,
        editable,
        deadline: { date: addDays(date, -1), hour: settings.cutoffHour },
        order: r?.o ?? null,
        item: r?.item ?? null,
        fallback,
        menu,
        state,
      };
    }),
  );

  // Offer: subscribe when there's nothing ahead; renew when coverage ends within 5 school days.
  let offer: Offer | null = null;
  const thisMonth = monthOf(today);
  const has = (m: string) => live.some((x) => x.month === m);
  if (!pendingSub) {
    const target = !lastEnd ? (has(thisMonth) ? nextMonth(thisMonth) : thisMonth) : days.filter((d) => d.date >= firstEditableDate(settings.cutoffHour)).length <= 5 ? nextMonth(monthOf(lastEnd)) : null;
    if (target && !has(target)) {
      let q = await quoteForMonth(target);
      let month = target;
      if (!q && target === thisMonth) {
        month = nextMonth(thisMonth);
        q = has(month) ? null : await quoteForMonth(month);
      }
      if (q) offer = { month, amount: q.amount, days: q.days };
    }
  }

  const next = days.find((d) => d.editable) ?? null;
  return {
    child,
    today,
    cutoffHour: settings.cutoffHour,
    days,
    todayView: days.find((d) => d.date === today) ?? null,
    next,
    needsChoice: days.find((d) => d.editable && d.state === "needs") ?? null,
    paidUntil: lastEnd,
    pending: pendingSub ? { id: pendingSub.id, month: pendingSub.month, amount: await liveAmount(pendingSub) } : null,
    offer,
    hasCoverage: days.length > 0,
  };
}

/** After choosing a meal, go to the next editable day that still needs a choice. */
export async function nextDayNeedingChoice(child: Member, after: ISODate) {
  const ov = await childOverview(child);
  return ov.days.find((d) => d.date > after && d.editable && d.state === "needs")?.date ?? null;
}
