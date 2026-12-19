/**
 * Pure subscription rules (no DB access) so they can be unit-tested.
 */
import {
  type ISODate,
  firstOfMonth,
  lastOfMonth,
  schoolDaysBetween,
  nextSchoolDayAfter,
  nextSchoolDayOnOrAfter,
} from "./dates";

export function round2(n: number) {
  return Math.round(n * 100) / 100;
}

/**
 * Quote for a month's subscription that would start covering on
 * `earliestStart` (normally the first date that can still be ordered).
 * Full month → full price. Joining mid-month → price × remaining / total
 * school days.
 */
export function quoteMonth(
  month: string,
  monthlyPrice: number,
  earliestStart: ISODate,
  closed: Set<ISODate>,
): { startDate: ISODate; endDate: ISODate; days: number; totalDays: number; amount: number } | null {
  const first = firstOfMonth(month);
  const last = lastOfMonth(month);
  const all = schoolDaysBetween(first, last, closed);
  const from = earliestStart > first ? earliestStart : first;
  const remaining = all.filter((d) => d >= from);
  if (remaining.length === 0 || all.length === 0) return null;
  const amount = remaining.length === all.length ? monthlyPrice : round2((monthlyPrice * remaining.length) / all.length);
  return {
    startDate: remaining[0],
    endDate: remaining[remaining.length - 1],
    days: remaining.length,
    totalDays: all.length,
    amount,
  };
}

export type Coverage = { id: string; startDate: ISODate; endDate: ISODate };

/**
 * Extend a subscription by one school day (used when a parent skips a day
 * in time, or the shop closes on a covered day). Later subscriptions of the
 * same child that would now overlap are pushed forward by one school day
 * too, so no paid day is ever lost.
 *
 * `subs` must be this child's subscriptions sorted by startDate.
 * Returns the subscriptions whose dates changed.
 */
export function extendByOneDay(subs: Coverage[], targetId: string, closed: Set<ISODate>): Coverage[] {
  const changed: Coverage[] = [];
  const idx = subs.findIndex((s) => s.id === targetId);
  if (idx === -1) return changed;
  const target = { ...subs[idx], endDate: nextSchoolDayAfter(subs[idx].endDate, closed) };
  changed.push(target);
  let prevEnd = target.endDate;
  for (let i = idx + 1; i < subs.length; i++) {
    const s = subs[i];
    if (s.startDate > prevEnd) break;
    const shifted = {
      ...s,
      startDate: nextSchoolDayAfter(s.startDate, closed),
      endDate: nextSchoolDayAfter(s.endDate, closed),
    };
    changed.push(shifted);
    prevEnd = shifted.endDate;
  }
  return changed;
}

/** Re-anchor a pending quote at payment time if its start has already passed. */
export function requoteIfStale<T extends { startDate: ISODate }>(
  month: string,
  monthlyPrice: number,
  earliestStart: ISODate,
  closed: Set<ISODate>,
  current: T,
) {
  if (current.startDate >= nextSchoolDayOnOrAfter(earliestStart, closed)) return null;
  return quoteMonth(month, monthlyPrice, earliestStart, closed);
}

/**
 * If an earlier subscription was extended into this period (skipped days),
 * push this period forward so the two don't overlap — keeping the same
 * number of school days.
 */
export function shiftPast<T extends { startDate: ISODate; endDate: ISODate }>(q: T, prevEnd: ISODate | null, closed: Set<ISODate>): T {
  if (!prevEnd) return q;
  let { startDate, endDate } = q;
  while (startDate <= prevEnd) {
    startDate = nextSchoolDayAfter(startDate, closed);
    endDate = nextSchoolDayAfter(endDate, closed);
  }
  return { ...q, startDate, endDate };
}
