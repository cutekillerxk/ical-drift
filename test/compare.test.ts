import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { compare, run } from "../src/compare.ts";
import { demo } from "../src/demo.ts";
import { decode, LIMITS, Problem } from "../src/model.ts";
import { cal, ev, one, compareFiles, inspect, opts } from "./helpers.ts";

test("the two demo exports have the same occurrence count but differ six times", () => {
  const report = compare(demo);
  assert.deepEqual(report.totals, { shifted: 2, edited: 1, added: 1, missing: 1, review: 1, same: 3 });
  assert.equal(report.before.occurrences, 8);
  assert.equal(report.after.occurrences, 8);
  assert.deepEqual(report.rows.filter(r => r.kind === "shifted").map(r => r.deltaSeconds), [3600, -86400]);
  assert.equal(report.notices.length, 0);
  for (const side of ["before", "after"] as const) {
    const fixture = readFileSync(`examples/${side}.ics`, "utf8").replace(/\r?\n/g, "\r\n");
    assert.equal(demo[side], fixture);
  }
});

test("an identical calendar, including moved exceptions, has no differences", () => {
  const r = compare({ ...demo, after: demo.before });
  assert.ok(r.rows.every(row => row.kind === "same"));
  assert.equal(r.totals.same, 8);
});

const roomBefore = readFileSync("examples/location-before.ics", "utf8");
const roomAfter = readFileSync("examples/location-after.ics", "utf8");

test("a moved exception compares its own room in either direction", () => {
  for (const reverse of [false, true]) {
    const r = reverse ? compareFiles(roomAfter, roomBefore) : compareFiles(roomBefore, roomAfter);
    assert.equal(r.totals.same, 1);
    assert.equal(r.totals.edited, 1);
    assert.equal(r.rows[0].before?.location, "Room 2");
    const change = r.rows[1];
    assert.equal(change.pairing, "slot");
    assert.deepEqual(change.fields, ["location"]);
    const [specified, omitted] = reverse ? [change.after, change.before] : [change.before, change.after];
    assert.equal(specified?.location, "Room 2");
    assert.equal(specified?.locationUnspecified, undefined);
    assert.equal(omitted?.location, "");
    assert.equal(omitted?.locationUnspecified, true);
    assert.equal(omitted?.start, "2026-03-17T14:00:00Z");
  }
});

test("empty and absent exception locations agree, even when only the master changes rooms", () => {
  const empty = roomBefore.replace(/LOCATION:Room 2(?=\r?\nEND:VEVENT\r?\nEND:VCALENDAR)/, "LOCATION:");
  assert.equal(compareFiles(empty, roomAfter).totals.same, 2);
  const movedMaster = roomAfter.replace("Room 2", "Room 8");
  const r = compareFiles(roomAfter, movedMaster);
  assert.equal(r.totals.edited, 1);
  assert.equal(r.rows[0].after?.location, "Room 8");
  assert.equal(r.rows[1].kind, "same");
  assert.equal(r.rows[1].after?.location, "");
});

test("an exception can inherit its title and duration without borrowing the series location", () => {
  const master = one("DTSTART:20260310T130000Z", "1", "DURATION:PT1H", "LOCATION:Room 2", "RRULE:FREQ=WEEKLY;COUNT=2");
  const move = ev("UID:1", "RECURRENCE-ID:20260317T130000Z", "DTSTART:20260317T140000Z");
  const item = compareFiles(cal(master, move)).rows[1].before;
  assert.equal(item?.title, "Example");
  assert.equal(item?.end, "2026-03-17T15:00:00Z");
  assert.equal(item?.location, "");
  assert.equal(item?.locationUnspecified, true);
  const noRoom = compareFiles(cal(master.replace("LOCATION:Room 2", "LOCATION:"), move));
  assert.equal(noRoom.rows[1].before?.locationUnspecified, undefined);
});

test("time-zone spelling and bookkeeping timestamps are ignored, with no description or email in report", () => {
  const a = one("DTSTART:20260315T130000Z", "test@example.org", "DTSTAMP:20260301T100000Z", "DESCRIPTION:secret");
  const b = one("DTSTART;TZID=America/New_York:20260315T090000", "test@example.org", "ATTENDEE:mailto:test@example.org");
  const r = compareFiles(cal(a), cal(b));
  assert.equal(r.totals.same, 1);
  assert.doesNotMatch(JSON.stringify(r), /secret|test@example/);
});

test("folds, text escapes, BOM, LF, lowercase properties and alarm nesting", () => {
  const event = ev("uid:1", "summary:First\\, Sec", " ond", "location:Room\\; A", "dtstart:20260315T130000Z",
    "BEGIN:VALARM", "SUMMARY:alarm", "END:VALARM");
  const r = compareFiles("\uFEFF" + cal(event).replaceAll("\r", ""), cal());
  assert.equal(r.rows[0].before?.title, "First, Second");
  assert.equal(r.rows[0].before?.location, "Room; A");
});

test("different UID never becomes an automatic match", () => {
  const a = cal(one());
  const b = cal(one(undefined, "2"));
  const suggested = compareFiles(a, b);
  assert.equal(suggested.rows[0].kind, "review");
  assert.equal(suggested.rows[0].pairing, "content");
  const strict = compareFiles(a, b, { suggest: false });
  assert.equal(strict.totals.added, 1);
  assert.equal(strict.totals.missing, 1);
});

test("a probable new UID with an hour of drift remains a review suggestion", () => {
  const r = compareFiles(cal(one()), cal(one("DTSTART:20260301T140000Z", "a")));
  assert.equal(r.rows[0].kind, "review");
  assert.equal(r.rows[0].pairing, "similar");
  assert.equal(r.rows[0].deltaSeconds, 3600);
});

test("unrelated or ambiguous candidates are never paired by title alone", () => {
  const a = cal(one(), one(undefined, "2"));
  const b = cal(one(undefined, "3"));
  const r = compareFiles(a, b);
  assert.equal(r.totals.review, 0);
  assert.equal(r.totals.missing, 2);
  assert.equal(r.rows.filter(row => row.duplicate === "before").length, 2);
  const far = compareFiles(cal(one()), cal(one("DTSTART:20260310T130000Z", "2")));
  assert.equal(far.totals.review, 0);
});

test("same UID can represent a renamed, relocated or re-timed event", () => {
  const r = compareFiles(cal(one()), cal(ev("UID:1", "SUMMARY:Renamed", "LOCATION:Room 1",
    "DTSTART:20260312T140000Z", "DURATION:PT1H")));
  assert.equal(r.rows[0].kind, "shifted");
  assert.deepEqual(r.rows[0].fields, ["start", "duration", "title", "location"]);
});

test("an all-day move is expressed in calendar days, not seconds", () => {
  const r = compareFiles(cal(one("DTSTART;VALUE=DATE:20260307")), cal(one("DTSTART;VALUE=DATE:20260309")));
  assert.equal(r.rows[0].deltaDays, 2);
  assert.equal(r.rows[0].deltaSeconds, undefined);
});

test("ambiguous recurrence shifts are not guessed", () => {
  const a = one("DTSTART:20260302T090000Z", "1", "RRULE:FREQ=HOURLY;COUNT=3");
  const b = one("DTSTART:20260302T093000Z", "1", "RRULE:FREQ=HOURLY;COUNT=3");
  const r = compareFiles(cal(a), cal(b));
  assert.equal(r.totals.shifted, 0);
  assert.equal(r.totals.missing, 3);
});

test("a malformed group suppresses its counterpart rather than inventing an absence", () => {
  const a = cal(one("DTSTART;TZID=Custom/Unsupported:20260301T110000"), one(undefined, "valid"));
  const b = cal(one(), one(undefined, "valid"));
  const r = compareFiles(a, b);
  assert.equal(r.before.skipped, 1);
  assert.equal(r.after.skipped, 1);
  assert.equal(r.totals.same, 1);
  assert.deepEqual(r.notices.map(n => n.code), ["unknown-zone", "counterpart"]);
});

test("invalid or unsupported VEVENTs are explicitly isolated", () => {
  const cases = [
    [ev("DTSTART:20260309T120000Z"), "no-id"],
    [one("DTSTART:20260231T120000Z"), "invalid-date"],
    [one("DTSTART:20260301T130000ZEXTRA"), "invalid-date"],
    [one("DTSTART:20260301T130000Z", "1", "DTEND;VALUE=DATE:20260309"), "invalid-date"],
    [one("DTSTART:20260301T130000Z", "1", "DTEND:20260301T090000Z"), "duration"],
    [one(undefined, "1", "DURATION:-PT1H"), "duration"],
    [one(undefined, "1", "RRULE:FREQ=SECONDLY"), "frequency"],
    [one(undefined, "1", "RRULE:FREQ=DAILY;COUNT=0"), "rule"],
    [one(undefined, "1", "RRULE:FREQ=DAILY;COUNT=2;COUNT=4"), "rule"],
    [one(undefined, "1", "RDATE;VALUE=PERIOD:20260302T110000Z/PT1H"), "period"],
    [one(undefined, "1", "RECURRENCE-ID:20260301T130000Z"), "detached"],
  ];
  for (const [event, code] of cases) {
    const r = inspect(event);
    assert.equal(r.notices[0].code, code, event);
    assert.equal(r.before.skipped, 1);
    assert.equal(r.rows.length, 0);
  }
});

test("duplicate masters, conflicting exceptions and range overrides are not silently resolved", () => {
  const recurrence = one(undefined, "1", "RRULE:FREQ=DAILY;COUNT=5");
  const duplicate = compareFiles(cal(one(), one()), cal());
  assert.equal(duplicate.notices[0].code, "duplicate");
  assert.equal(duplicate.before.skipped, 2);
  const range = compareFiles(cal(recurrence, one(undefined, "1",
    "RECURRENCE-ID;RANGE=THISANDFUTURE:20260301T130000Z")), cal());
  assert.equal(range.notices[0].code, "range");
  const conflict = compareFiles(cal(recurrence, one(undefined, "1", "RECURRENCE-ID:20260310T130000Z")), cal());
  assert.equal(conflict.notices[0].code, "exception");
});

test("bad input structure, malformed encoding and invalid windows fail clearly", () => {
  for (const text of ["hello", "BEGIN:VCALENDAR", cal() + cal(), cal("BEGIN:VEVENT\nEND:FOO")]) {
    assert.deepEqual(run({ before: text, after: cal(), options: opts }), { error: "calendar", side: "before" });
  }
  assert.throws(() => decode(new Uint8Array([0xc0, 0xc0]), "before"),
    e => e instanceof Problem && e.code === "encoding");
  assert.throws(() => decode(new Uint8Array(LIMITS.bytes + 1), "after"),
    e => e instanceof Problem && e.code === "bytes");
  assert.throws(() => compareFiles(cal(), cal(), { zone: "Unknown/Test" }),
    e => e instanceof Problem && e.code === "zone");
  for (const to of ["2026-02-01", "2026-13-10", "2026-02-29", "2030-01-01"]) {
    assert.throws(() => compareFiles(cal(), cal(), { to }), e => e instanceof Problem && e.code === "dates");
  }
});

test("every input occurrence is represented once and reversing files swaps one-sided categories", () => {
  const reverse = compare({ ...demo, before: demo.after, after: demo.before });
  const forward = compare(demo);
  for (const r of [reverse, forward]) {
    assert.equal(r.rows.filter(x => x.before).length, r.before.occurrences);
    assert.equal(r.rows.filter(x => x.after).length, r.after.occurrences);
    assert.equal(Object.values(r.totals).reduce((a, b) => a + b), r.rows.length);
  }
  assert.equal(reverse.totals.added, forward.totals.missing);
  assert.equal(reverse.totals.missing, forward.totals.added);
});
