import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compare } from "../src/compare.ts";
import { allDayDemo } from "../src/demo.ts";
import { csv, textReport, withoutText } from "../src/format.ts";
import { cal, compareFiles, ev, one } from "./helpers.ts";

const day = (start: string, end?: string, ...args: string[]) =>
  one("DTSTART;VALUE=DATE:" + start, "1", ...(end ? ["DTEND;VALUE=DATE:" + end] : []), ...args);
const bad = day("20260301", "20260301");

test("an invalid explicit end stays excluded alongside its same-UID counterpart", () => {
  const r = compare(allDayDemo);
  assert.deepEqual(r.before, { events: 2, skipped: 1, occurrences: 1 });
  assert.deepEqual(r.before, r.after);
  assert.deepEqual(r.rows.map(x => x.kind), ["same"]);
  assert.deepEqual(r.notices.map(x => x.code), ["all-day-end", "counterpart"]);
  assert.deepEqual(r.notices[0].allDayEnd, {
    date: "2028-02-29", oneDayEnd: "2028-03-01",
    other: { event: 1, start: "2028-02-29", end: "2028-03-01" },
  });
  const safe = withoutText(r);
  assert.doesNotMatch(JSON.stringify(safe), /Office closed|handover|example.invalid/);
  assert.deepEqual(safe.notices[0].allDayEnd, r.notices[0].allDayEnd);
  assert.match(textReport(safe, "zh"), /迁移后 #1 · 2028-02-29 → 2028-03-01/);
  assert.match(textReport(safe, "en"), /For one day, end on 2028-03-01/);
  assert.match(csv(safe), /"1","1"\r\n$/);
  for (const side of ["before", "after"] as const) {
    const name = new URL(`../examples/all-day-${side}.ics`, import.meta.url);
    assert.equal(readFileSync(name, "utf8").replaceAll("\r\n", "\n"), allDayDemo[side].replaceAll("\r\n", "\n"));
  }
});

test("a one-day illustration does not replace the actual duration in the other export", () => {
  const r = compareFiles(cal(one(undefined, "unrelated"), day("20260301", "20260305")), cal(bad));
  const notice = r.notices.find(n => n.code === "all-day-end")!;
  assert.equal(notice.side, "after");
  assert.deepEqual(notice.allDayEnd, {
    date: "2026-03-01", oneDayEnd: "2026-03-02",
    other: { event: 2, start: "2026-03-01", end: "2026-03-05" },
  });
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].before?.event, 1);
});

test("no inferred counterpart for different IDs, times, exclusions or recurrences", () => {
  for (const other of [
    bad.replace("UID:1", "UID:2"), bad, day("20260501"), one(), day("20260331", undefined, "RRULE:FREQ=DAILY;COUNT=3"),
    day("20260301", undefined, "RDATE;VALUE=DATE:20260415"),
  ]) {
    const r = compareFiles(cal(bad), cal(other));
    const n = r.notices.find(x => x.side === "before" && x.code === "all-day-end")!;
    assert.equal(n.allDayEnd!.other, undefined);
  }
  const implicit = compareFiles(cal(bad), cal(day("20260301")));
  assert.equal(implicit.notices[0].allDayEnd?.other?.end, "2026-03-02");
});

test("an invalid override identifies its own VEVENT, while excluding the entire series", () => {
  const master = day("20260301", undefined, "RRULE:FREQ=WEEKLY;COUNT=2");
  const override = ev("UID:1", "SUMMARY:Moved", "RECURRENCE-ID;VALUE=DATE:20260308",
    "DTSTART;VALUE=DATE:20260309", "DTEND;VALUE=DATE:20260309");
  const r = compareFiles(cal(master, override), cal(day("20260309")));
  assert.equal(r.notices[0].event, 2);
  assert.equal(r.notices[0].title, "Moved");
  assert.equal(r.notices[0].skipped, 2);
  assert.deepEqual(r.notices[0].allDayEnd, { date: "2026-03-09", oneDayEnd: "2026-03-10" });
  assert.equal(r.after.skipped, 1);
  assert.equal(r.rows.length, 0);
});

test("distinguish omitted, equal and reversed ends, including December 31", () => {
  const implicit = compareFiles(cal(day("20260301")), cal(day("20260301", "20260302")));
  assert.equal(implicit.totals.same, 1);
  assert.equal(implicit.before.skipped, 0);
  for (const event of [day("20260302", "20260301"), day("20260301", "20260301", "DURATION:P1D")]) {
    const r = compareFiles(cal(event), cal());
    assert.equal(r.notices[0].code, "duration");
    assert.equal(r.notices[0].allDayEnd, undefined);
  }
  const dec = compareFiles(cal(day("20261231", "20261231")), cal(day("20261231")));
  assert.deepEqual(dec.notices[0].allDayEnd, { date: "2026-12-31", oneDayEnd: "2027-01-01" });
  assert.equal(dec.rows.length, 0);
});
