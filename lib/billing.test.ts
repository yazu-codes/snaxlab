import { test } from "node:test";
import assert from "node:assert/strict";
import { quoteMonth, extendByOneDay } from "./billing";
import { isBeforeCutoff, firstEditableDate, schoolDaysBetween, lastOfMonth } from "./dates";

const closed = new Set(["2027-03-03"]); // Liberation Day (Wed)

test("full month costs the full price", () => {
  const q = quoteMonth("2027-03", 70, "2027-02-20", closed)!;
  assert.equal(q.amount, 70);
  assert.equal(q.startDate, "2027-03-01");
  assert.equal(q.endDate, "2027-03-31");
  assert.equal(q.totalDays, 22); // 23 weekdays minus 3 March
});

test("mid-month sign-up is pro-rated by school days", () => {
  const q = quoteMonth("2027-03", 66, "2027-03-22", closed)!;
  assert.equal(q.days, 8); // 22..31 weekdays
  assert.equal(q.amount, 24); // 66 * 8 / 22
});

test("no quote when the month is over", () => {
  assert.equal(quoteMonth("2027-03", 70, "2027-04-01", closed), null);
});

test("skip extends end by one school day and cascades into next month", () => {
  const subs = [
    { id: "mar", startDate: "2027-03-01", endDate: "2027-03-31" },
    { id: "apr", startDate: "2027-04-01", endDate: "2027-04-30" },
  ];
  const changed = extendByOneDay(subs, "mar", closed);
  assert.deepEqual(changed, [
    { id: "mar", startDate: "2027-03-01", endDate: "2027-04-01" },
    { id: "apr", startDate: "2027-04-02", endDate: "2027-05-03" },
  ]);
});

test("extension skips weekends and closed days", () => {
  const changed = extendByOneDay([{ id: "a", startDate: "2027-02-01", endDate: "2027-03-02" }], "a", closed);
  assert.equal(changed[0].endDate, "2027-03-04");
});

test("cutoff is 19:00 Sofia the day before", () => {
  // 2027-03-09 16:59 UTC = 18:59 Sofia (UTC+2)
  assert.equal(isBeforeCutoff("2027-03-10", 19, new Date("2027-03-09T16:59:00Z")), true);
  assert.equal(isBeforeCutoff("2027-03-10", 19, new Date("2027-03-09T17:00:00Z")), false);
  assert.equal(firstEditableDate(19, new Date("2027-03-09T17:00:00Z")), "2027-03-11");
});

test("cutoff respects summer time (UTC+3)", () => {
  assert.equal(isBeforeCutoff("2027-06-10", 19, new Date("2027-06-09T15:59:00Z")), true);
  assert.equal(isBeforeCutoff("2027-06-10", 19, new Date("2027-06-09T16:00:00Z")), false);
});

test("month helpers", () => {
  assert.equal(lastOfMonth("2028-02"), "2028-02-29");
  assert.equal(schoolDaysBetween("2027-01-01", "2027-01-10", new Set()).length, 6);
});

test("new month starts after a previous month's extension", async () => {
  const { shiftPast } = await import("./billing");
  const q = quoteMonth("2027-04", 70, "2027-03-01", closed)!;
  const shifted = shiftPast(q, "2027-04-01", closed);
  assert.equal(shifted.startDate, "2027-04-02");
  assert.equal(shifted.endDate, "2027-05-03");
});
