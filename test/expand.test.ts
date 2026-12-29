import test from "node:test";
import assert from "node:assert/strict";
import { LIMITS, Problem } from "../src/model.ts";
import { cal, ev, one, compareFiles, inspect } from "./helpers.ts";

const local = "DTSTART;TZID=America/New_York:20260302T090000";
const rule = "RRULE:FREQ=WEEKLY;COUNT=4";
const weekly = one(local, "1", rule, "DURATION:PT45M");

test("New York wall times stay at 09:00 after spring forward", () => {
  const r = inspect(weekly);
  assert.deepEqual(r.rows.map(x => x.before?.start), [
    "2026-03-02T14:00:00Z", "2026-03-09T13:00:00Z", "2026-03-16T13:00:00Z", "2026-03-23T13:00:00Z",
  ]);
  assert.equal(r.rows[1].before?.end, "2026-03-09T13:45:00Z");
});

test("weekly Los Angeles meetings that cross UTC midnight stay on the intended Pacific day", () => {
  const night = one("DTSTART;TZID=America/Los_Angeles:20260115T180000", "1", rule);
  const r = inspect(night, { zone: "America/Los_Angeles", from: "2026-01-15", to: "2026-01-15" });
  assert.equal(r.rows[0].before?.start, "2026-01-16T02:00:00Z");
  assert.equal(r.rows.length, 1);
});

test("calendar days and DTEND are preserved across both date line and DST", () => {
  for (const zone of ["Pacific/Kiritimati", "Pacific/Honolulu", "Europe/Berlin"]) {
    const r = inspect(one("DTSTART;VALUE=DATE:20260307", "1", "DTEND;VALUE=DATE:20260309",
      "RRULE:FREQ=DAILY;UNTIL=20260309"), { zone });
    assert.equal(r.rows.length, 3);
    assert.equal(r.rows[0].before?.start, "2026-03-07");
    assert.equal(r.rows[2].before?.end, "2026-03-11");
  }
});

test("all-day UNTIL is inclusive and EXDATE wins over DTSTART and RDATE", () => {
  const r = inspect(one("DTSTART;VALUE=DATE:20260305", "1", "RRULE:FREQ=DAILY;UNTIL=20260308",
    "RDATE;VALUE=DATE:20260308,20260309", "EXDATE;VALUE=DATE:20260305,20260309"));
  assert.deepEqual(r.rows.map(x => x.before?.start), ["2026-03-06", "2026-03-07", "2026-03-08"]);
  assert.equal(r.rows[2].before?.end, "2026-03-09");
});

test("a positional monthly rule with its only valid instance excluded produces no events", () => {
  // Minimal regression for the shape of nextcloud/calendar#6323.
  const r = inspect(one("DTSTART;TZID=America/Chicago:20240419T100000", "1",
    "RRULE:FREQ=MONTHLY;BYDAY=3FR;UNTIL=20240517T045959Z",
    "EXDATE;TZID=America/Chicago:20240419T100000"), { from: "2024-04-01", to: "2024-06-01" });
  assert.equal(r.rows.length, 0);
  assert.equal(r.before.skipped, 0);
});

test("EXDATE and RDATE align by instant across zones", () => {
  const r = inspect(one(local, "1", rule, "EXDATE:20260302T140000Z,20260309T130000Z",
    "RDATE;TZID=Europe/London:20260305T140000,20260316T130000"));
  assert.deepEqual(r.rows.map(x => x.before?.start), [
    "2026-03-05T14:00:00Z", "2026-03-16T13:00:00Z", "2026-03-23T13:00:00Z",
  ]);
});

test("a moved instance can enter or exit a window and inherits its original duration", () => {
  const moved = ev("UID:1", "RECURRENCE-ID:20260302T140000Z", "DTSTART:20260310T180000Z");
  const r = compareFiles(cal(weekly, moved), cal(), { from: "2026-03-10", to: "2026-03-10" });
  assert.equal(r.rows[0].before?.original, "2026-03-02T14:00:00Z");
  assert.equal(r.rows[0].before?.end, "2026-03-10T18:45:00Z");
  assert.equal(r.rows[0].before?.title, "Example");
  const exit = compareFiles(cal(weekly, moved), cal(), { to: "2026-03-02" });
  assert.equal(exit.rows.length, 0);
});

test("a bogus recurrence ID moved into a one-day window still excludes its UID on both sides", () => {
  const master = one("DTSTART:20260302T140000Z", "1", "RRULE:FREQ=WEEKLY;COUNT=2");
  const invalid = ev("UID:1", "RECURRENCE-ID:20260316T140000Z", "DTSTART:20260319T140000Z");
  for (const dates of [{}, { from: "2026-03-19", to: "2026-03-19" }]) {
    const report = compareFiles(cal(master, invalid), cal(master), dates);
    assert.deepEqual(report.notices.map(x => x.code), ["exception", "counterpart"]);
    assert.equal(report.rows.length, 0);
    assert.equal(report.before.skipped, 2);
    assert.equal(report.after.skipped, 1);
  }
});

test("a valid out-of-window RDATE or original start can move into view", () => {
  const master = one("DTSTART;VALUE=DATE:20260201", "1", "RDATE;VALUE=DATE:20260215");
  for (const date of ["20260201", "20260215"]) {
    const moved = ev("UID:1", "RECURRENCE-ID;VALUE=DATE:" + date, "DTSTART;VALUE=DATE:20260312");
    const report = compareFiles(cal(master, moved), cal());
    assert.equal(report.before.skipped, 0);
    assert.equal(report.rows[0].before?.start, "2026-03-12");
  }
});

test("duplicate UTC RDATE preserves the rule's wall-clock duration across DST", () => {
  const series = (...extras: string[]) => cal(one("DTSTART;TZID=America/New_York:20260306T090000",
    "1", "RRULE:FREQ=DAILY;COUNT=3", "DURATION:P1D", ...extras));
  const report = compareFiles(series(), series("RDATE:20260307T140000Z"));
  assert.equal(report.rows.length, 3);
  assert.equal(report.rows[1].after?.end, "2026-03-08T13:00:00Z");
  assert.equal(report.totals.edited, 0);
});

test("cancellation overrides do not require DTSTART", () => {
  const cancelled = ev("UID:1", "RECURRENCE-ID:20260302T140000Z", "STATUS:CANCELLED");
  const r = compareFiles(cal(cancelled, weekly), cal());
  assert.equal(r.rows.length, 3);
  assert.equal(r.rows[0].before?.start, "2026-03-09T13:00:00Z");
  assert.equal(inspect(ev("UID:1", "STATUS:CANCELLED")).rows.length, 0);
});

test("the zone for floating timestamps is explicit, even in floating UNTIL rules", () => {
  const r = inspect(one("DTSTART:20260302T090000", "1", "RRULE:FREQ=WEEKLY;UNTIL=20260309T090000"));
  assert.equal(r.rows[1].before?.start, "2026-03-09T13:00:00Z");
  assert.equal(r.notices.find(n => n.code === "floating")?.skipped, 0);
});

test("quoted Windows time zones map via CLDR and flag the assumption", () => {
  const r = inspect(one('DTSTART;TZID="Eastern Standard Time":20260309T090000'));
  assert.equal(r.rows[0].before?.start, "2026-03-09T13:00:00Z");
  assert.ok(r.notices.some(n => n.code === "windows"));
});

test("time zone definitions in an export are explicitly disclosed", () => {
  const zone = "BEGIN:VTIMEZONE\nTZID:America/New_York\nEND:VTIMEZONE";
  const r = compareFiles(cal(zone, weekly), cal());
  assert.ok(r.notices.some(n => n.code === "embedded"));
});

test("a nominal day differs from exactly 24 hours at DST", () => {
  const dt = "DTSTART;TZID=America/New_York:20260307T090000";
  const r = compareFiles(cal(one(dt, "1", "DURATION:P1D")), cal(one(dt, "1", "DURATION:PT24H")));
  assert.equal(r.rows[0].before?.end, "2026-03-08T13:00:00Z");
  assert.equal(r.rows[0].after?.end, "2026-03-08T14:00:00Z");
  assert.deepEqual(r.rows[0].fields, ["duration"]);
});

test("spring gap is skipped in a generated series, explicit gap time is disclosed", () => {
  const dt = "DTSTART;TZID=America/New_York:20260307T023000";
  const r = inspect(one(dt, "1", "RRULE:FREQ=DAILY;COUNT=3"));
  assert.deepEqual(r.rows.map(x => x.before?.start), [
    "2026-03-07T07:30:00Z", "2026-03-09T06:30:00Z", "2026-03-10T06:30:00Z",
  ]);
  const explicit = inspect(one("DTSTART;TZID=America/New_York:20260308T023000"));
  assert.equal(explicit.rows[0].before?.start, "2026-03-08T07:30:00Z");
  assert.ok(explicit.notices.some(n => n.code === "dst-edge"));
});

const firstInGap = "DTSTART;TZID=America/New_York:20260308T023000";

test("a gap DTSTART counts once but does not change later local hours", () => {
  for (const dt of [firstInGap, "DTSTART:20260308T023000"]) {
    for (const limit of ["COUNT=2", dt === firstInGap ? "UNTIL=20260315T063000Z" : "UNTIL=20260315T023000"]) {
      const r = inspect(one(dt, "1", "RRULE:FREQ=WEEKLY;BYDAY=SU;" + limit));
      assert.deepEqual(r.rows.map(row => row.before?.start), [
        "2026-03-08T07:30:00Z", "2026-03-15T06:30:00Z",
      ], dt + " " + limit);
      assert.equal(r.before.skipped, 0);
      assert.ok(r.notices.some(n => n.code === "dst-edge"));
    }
  }
  const once = inspect(one(firstInGap, "1", "RRULE:FREQ=DAILY;COUNT=1", "EXDATE:20260308T073000Z"));
  assert.equal(once.before.occurrences, 0);
  assert.equal(once.before.skipped, 0);
});

test("a half-hour gap preserves minutes and seconds, including explicit clock filters", () => {
  const series = one("DTSTART;TZID=Australia/Lord_Howe:20261004T021032", "1",
    "RRULE:FREQ=DAILY;BYHOUR=2;BYMINUTE=10;BYSECOND=32;COUNT=2");
  const r = inspect(series, { from: "2026-10-01", to: "2026-10-10", zone: "Australia/Lord_Howe" });
  assert.deepEqual(r.rows.map(row => row.before?.start), [
    "2026-10-03T15:40:32Z", "2026-10-04T15:10:32Z",
  ]);
});

test("an explicit first gap counts but a later generated gap does not consume COUNT", () => {
  const r = inspect(one(firstInGap, "1", "RRULE:FREQ=WEEKLY;COUNT=54"),
    { from: "2027-03-01", to: "2027-03-31" });
  assert.deepEqual(r.rows.map(row => row.before?.start), [
    "2027-03-07T07:30:00Z", "2027-03-21T06:30:00Z",
  ]);
});

test("a gap start keeps EXDATE and an override entering from outside the window aligned", () => {
  const master = one(firstInGap, "1", "RRULE:FREQ=WEEKLY;COUNT=3", "EXDATE:20260315T063000Z");
  const moved = ev("UID:1", "RECURRENCE-ID:20260322T063000Z", "DTSTART:20260316T130000Z");
  const r = compareFiles(cal(master, moved), cal(), { from: "2026-03-10", to: "2026-03-17" });
  assert.equal(r.before.skipped, 0);
  assert.deepEqual(r.rows.map(row => row.before?.start), ["2026-03-16T13:00:00Z"]);
  assert.equal(r.rows[0].before?.original, "2026-03-22T06:30:00Z");
});

test("unsupported gap rules are isolated without dropping other UIDs or guessing dates", () => {
  for (const pattern of ["FREQ=HOURLY", "FREQ=DAILY;BYHOUR=2,9", "FREQ=MONTHLY;BYDAY=SU;BYSETPOS=2"]) {
    const a = cal(one(firstInGap, "a", "RRULE:" + pattern + ";COUNT=3"), one());
    const b = cal(one("DTSTART:20260308T073000Z", "a"), one());
    const r = compareFiles(a, b);
    assert.equal(r.before.skipped, 1);
    assert.equal(r.after.skipped, 1);
    assert.equal(r.totals.same, 1);
    assert.equal(r.rows.length, 1);
    assert.ok(r.notices.some(n => n.code === "gap-rule" && n.skipped === 1));
  }
  const invalid = inspect(one(firstInGap, "a", "RRULE:FREQ=WEEKLY;BYDAY=TU;COUNT=2"));
  assert.ok(invalid.notices.some(n => n.code === "rule" && n.detail === "DTSTART"));
  const skippedDate = inspect(one("DTSTART;TZID=Pacific/Apia:20111230T090000", "a", "RRULE:FREQ=DAILY;COUNT=2"),
    { from: "2011-12-29", to: "2012-01-01", zone: "Pacific/Apia" });
  assert.ok(skippedDate.notices.some(n => n.code === "gap-rule" && n.skipped === 1));
});

test("a recurring fall fold uses the first offset without changing subsequent local hours", () => {
  const r = inspect(one("DTSTART;TZID=America/New_York:20261101T013000", "1", "RRULE:FREQ=WEEKLY;COUNT=2"),
    { from: "2026-11-01", to: "2026-11-15" });
  assert.deepEqual(r.rows.map(row => row.before?.start), [
    "2026-11-01T05:30:00Z", "2026-11-08T06:30:00Z",
  ]);
  assert.equal(r.before.skipped, 0);
});

test("fall fold selects the first occurrence and discloses it", () => {
  const r = inspect(one("DTSTART;TZID=America/New_York:20261101T013000"), { from: "2026-11-01", to: "2026-11-02" });
  assert.equal(r.rows[0].before?.start, "2026-11-01T05:30:00Z");
  assert.ok(r.notices.some(n => n.code === "dst-edge"));
});

test("ending date includes the final second and excludes following midnight", () => {
  const r = compareFiles(cal(one("DTSTART:20260401T035959Z", "x"), one("DTSTART:20260401T040000Z", "y")), cal());
  assert.deepEqual(r.rows.map(x => x.before?.start), ["2026-04-01T03:59:59Z"]);
});

test("too many visible occurrences abort instead of truncating", () => {
  const event = one(local, "1", "RRULE:FREQ=HOURLY;BYMINUTE=0,30");
  assert.throws(() => inspect(event, { to: "2028-02-28" }),
    e => e instanceof Problem && e.code === "occurrences" && e.side === "before");
  assert.ok(LIMITS.occurrences < 30_000);
});

test("out-of-range BY values are never silently discarded by a permissive library", () => {
  for (const part of [
    "BYHOUR=99", "BYMINUTE=1,-2", "BYSECOND=70", "BYDAY=0MO", "BYDAY=54TU", "BYMONTHDAY=0",
    "BYYEARDAY=367", "BYWEEKNO=54", "BYMONTH=13", "BYSETPOS=-367", "WKST=ZZ", "UNTIL=20260231T000000Z",
  ]) {
    const r = inspect(one(local, "1", "RRULE:FREQ=YEARLY;" + part));
    assert.equal(r.before.skipped, 1, part);
    assert.equal(r.notices[0].code, "rule", part);
  }
});

test("DTSTART outside the pattern is flagged instead of manufacturing an extra meeting", () => {
  for (const invalid of ["FREQ=WEEKLY;COUNT=3;BYDAY=TU", "FREQ=DAILY;UNTIL=20260301T140000Z"]) {
    const r = inspect(one(local, "1", "RRULE:" + invalid));
    assert.equal(r.before.skipped, 1);
    assert.equal(r.notices[0].detail, "DTSTART");
  }
});

test("a second timestamp cannot be smuggled past the first property value", () => {
  const r = inspect(one("DTSTART:20260302T090000Z:20260302T100000Z"));
  assert.equal(r.notices[0].code, "invalid-date");
  const quoted = inspect(one('DTSTART;X-SOURCE="test:example":20260302T090000Z'));
  assert.equal(quoted.before.occurrences, 1);
});
