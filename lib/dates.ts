/**
 * Date helpers. All business dates are plain "YYYY-MM-DD" strings in the
 * shop's timezone (Europe/Sofia), so there is no UTC/DST drift.
 */

export const TZ = "Europe/Sofia";

export type ISODate = string; // YYYY-MM-DD

/** Current date and time in Sofia. */
export function sofiaNow(now: Date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}` as ISODate,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
  };
}

function toUTC(d: ISODate) {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

function fromUTC(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  const x = toUTC(d);
  x.setUTCDate(x.getUTCDate() + n);
  return fromUTC(x);
}

export function isWeekend(d: ISODate) {
  const wd = toUTC(d).getUTCDay();
  return wd === 0 || wd === 6;
}

export function monthOf(d: ISODate) {
  return d.slice(0, 7);
}

export function firstOfMonth(month: string): ISODate {
  return `${month}-01`;
}

export function lastOfMonth(month: string): ISODate {
  const [y, m] = month.split("-").map(Number);
  return fromUTC(new Date(Date.UTC(y, m, 0)));
}

export function nextMonth(month: string) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

export function isSchoolDay(d: ISODate, closed: Set<ISODate>) {
  return !isWeekend(d) && !closed.has(d);
}

/** School days in [from, to] inclusive. */
export function schoolDaysBetween(from: ISODate, to: ISODate, closed: Set<ISODate>): ISODate[] {
  const out: ISODate[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) if (isSchoolDay(d, closed)) out.push(d);
  return out;
}

/** First school day on or after d. */
export function nextSchoolDayOnOrAfter(d: ISODate, closed: Set<ISODate>): ISODate {
  let x = d;
  while (!isSchoolDay(x, closed)) x = addDays(x, 1);
  return x;
}

/** First school day strictly after d. */
export function nextSchoolDayAfter(d: ISODate, closed: Set<ISODate>): ISODate {
  return nextSchoolDayOnOrAfter(addDays(d, 1), closed);
}

/**
 * Orders for `date` can be changed until `cutoffHour`:00 on the previous
 * calendar day (Sofia time).
 */
export function isBeforeCutoff(date: ISODate, cutoffHour: number, now: Date = new Date()) {
  const n = sofiaNow(now);
  const deadlineDay = addDays(date, -1);
  if (n.date < deadlineDay) return true;
  if (n.date > deadlineDay) return false;
  return n.hour < cutoffHour;
}

/** The earliest date whose order can still be changed right now. */
export function firstEditableDate(cutoffHour: number, now: Date = new Date()): ISODate {
  const n = sofiaNow(now);
  return n.hour < cutoffHour ? addDays(n.date, 1) : addDays(n.date, 2);
}

export function formatDate(d: ISODate, lang: "bg" | "en", opts: Intl.DateTimeFormatOptions = {}) {
  return new Intl.DateTimeFormat(lang === "bg" ? "bg-BG" : "en-GB", {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    ...opts,
  }).format(toUTC(d));
}
