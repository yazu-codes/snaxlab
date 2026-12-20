import { addDays, formatDate, type ISODate } from "./dates";
import type { Dict, Lang } from "./i18n";

/** "Today" / "Tomorrow" / "Tuesday, 22 Dec" — how a parent says it. */
export function dayLabel(date: ISODate, today: ISODate, lang: Lang, d: Dict, short = false) {
  if (date === today) return d.parent.today;
  if (date === addDays(today, 1)) return d.parent.tomorrow;
  return formatDate(date, lang, short ? { weekday: "short", day: "numeric", month: "short" } : { weekday: "long", day: "numeric", month: "short" });
}

/** Mid-sentence: "for tomorrow" / "for Thursday, 24 Dec" (BG weekdays are lowercase anyway). */
export function dayInSentence(date: ISODate, today: ISODate, lang: Lang, d: Dict) {
  const l = dayLabel(date, today, lang, d);
  return date === today || date === addDays(today, 1) ? l.toLocaleLowerCase(lang) : l;
}

/** When a deadline falls: "today" / "tomorrow" / "on Wednesday, 23 Dec" ("днес" / "утре" / "в сряда, 23.12"). */
export function deadlineDay(date: ISODate, today: ISODate, lang: Lang, d: Dict) {
  if (date === today || date === addDays(today, 1)) return dayLabel(date, today, lang, d).toLocaleLowerCase(lang);
  const w = formatDate(date, lang, { weekday: "long", day: "numeric", month: "short" });
  return lang === "bg" ? `${/^вт/i.test(w) ? "във" : "в"} ${w}` : `on ${w}`;
}

export function capitalise(s: string) {
  return s.charAt(0).toLocaleUpperCase() + s.slice(1);
}
