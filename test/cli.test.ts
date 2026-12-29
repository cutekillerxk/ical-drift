import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { csv, delta, textReport, when, withoutText } from "../src/format.ts";
import { compare } from "../src/compare.ts";
import { demo } from "../src/demo.ts";
import { cal, ev, compareFiles } from "./helpers.ts";

function cli(...args: string[]) {
  return spawnSync(process.execPath, ["src/cli.ts", ...args], { encoding: "utf8", timeout: 15_000 });
}

test("the isolated CLI and library produce the same JSON", () => {
  const result = cli("--demo", "--format", "json");
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), compare(demo));
  assert.equal(result.stderr, "");
});

test("version prints the runtime time zone database for reproducing clock discrepancies", () => {
  const output = cli("--version");
  assert.equal(output.status, 0);
  assert.ok(output.stdout.includes("tzdata " + (process.versions.tz ?? "?")));
  assert.ok(output.stdout.includes("Node " + process.versions.node));
});

test("all-day guidance survives redaction but the CLI still exits 3", () => {
  const args = ["examples/all-day-before.ics", "examples/all-day-after.ics",
    "--from", "2028-02-28", "--to", "2028-03-01", "--zone", "UTC", "--redact"];
  const plain = cli(...args);
  assert.equal(plain.status, 3);
  assert.match(plain.stdout, /DTSTART = DTEND = 2028-02-29/);
  assert.doesNotMatch(plain.stdout, /Office closed/);
  const output = cli(...args, "--check", "--format", "json");
  assert.equal(output.status, 3);
  const r = JSON.parse(output.stdout);
  assert.equal(r.notices[0].allDayEnd.other.end, "2028-03-01");
  assert.equal(r.totals.added + r.totals.missing, 0);
});

test("check mode signals differences, same inputs pass, invalid options fail", () => {
  const diff = cli("--demo", "--check");
  assert.equal(diff.status, 1);
  assert.match(diff.stdout, /Moved \+60 min/);
  const same = cli("examples/before.ics", "examples/before.ics", "--from", "2027-03-01", "--check");
  assert.equal(same.status, 0, same.stderr);
  assert.match(same.stdout, /Unchanged 8/);
  assert.equal(cli("--demo", "--bad").status, 2);
  assert.equal(cli("--demo", "--zone", "Etc/Bad-Zone").status, 2);
  assert.equal(cli("missing.ics", "examples/before.ics").status, 2);
});

test("check detects a later shift even when two starts resolve to the same spring instant", () => {
  const r = cli("examples/gap-before.ics", "examples/gap-after.ics", "--zone", "America/New_York",
    "--from", "2026-03-15", "--to", "2026-03-15", "--check", "--format", "json");
  assert.equal(r.status, 1, r.stderr);
  const report = JSON.parse(r.stdout);
  assert.equal(report.rows.length, 1);
  assert.equal(report.rows[0].deltaSeconds, 3600);
  assert.equal(report.rows[0].before.start, "2026-03-15T06:30:00Z");
  assert.equal(report.rows[0].after.start, "2026-03-15T07:30:00Z");
});

test("a location missing from an exception is visible in text and both exports, including redacted reports", () => {
  const args = ["examples/location-before.ics", "examples/location-after.ics", "--from", "2026-03-17",
    "--to", "2026-03-17", "--zone", "UTC", "--check"];
  const output = cli(...args, "--format", "json");
  assert.equal(output.status, 1, output.stderr);
  const report = JSON.parse(output.stdout);
  const [row] = report.rows;
  assert.equal(row.before.location, "Room 2");
  assert.equal(row.after.location, "");
  assert.equal(row.after.locationUnspecified, true);
  assert.deepEqual(row.fields, ["location"]);
  const [columns, data] = csv(report).trimEnd().split("\r\n").map(line => line.split(","));
  assert.equal(data[columns.indexOf("before_location")], '"Room 2"');
  assert.equal(data[columns.indexOf("after_location")], '""');
  const redacted = withoutText(report);
  for (const content of [JSON.stringify(redacted), csv(redacted), textReport(redacted, "en")]) {
    assert.doesNotMatch(content, /Workshop|Room 2/);
    assert.match(content, /location/);
  }
  assert.match(textReport(redacted, "en"), /This exception lists no location.*series location/);
  assert.match(textReport(redacted, "zh"), /该次例外未注明地点.*可能沿用/);
});

test("incomplete data exits 3 even in check mode", () => {
  const r = cli("examples/custom-zone.ics", "examples/after.ics", "--from", "2027-03-01", "--check", "--format", "json");
  assert.equal(r.status, 3);
  assert.equal(JSON.parse(r.stdout).before.skipped, 1);
  assert.match(r.stderr, /Incomplete/);
});

test("text redaction hides titles and locations without erasing time shifts", () => {
  const r = withoutText(compare(demo));
  for (const output of [JSON.stringify(r), textReport(r, "zh"), csv(r)]) {
    assert.doesNotMatch(output, /Studio walkthrough|Building 4/);
    assert.match(output, /2027-03-15/);
  }
  assert.equal(cli("--demo", "--redact", "--lang", "zh").stdout.includes("+60 分钟"), true);
});

test("a CSV with no comparable events still carries the skipped counts", () => {
  const bad = cal(ev("UID:1", "DTSTART;TZID=Unmapped/Office:20260301T130000"));
  const good = cal(ev("UID:1", "DTSTART:20260301T130000Z"));
  const lines = csv(compareFiles(bad, good)).trimEnd().split("\r\n");
  const header = lines[0].split(",");
  assert.equal(lines.length, 2);
  const summary = lines[1].split(",");
  assert.equal(summary.length, header.length);
  assert.equal(summary[0], '"summary"');
  assert.deepEqual(summary.slice(-2), ['"1"', '"1"']);
  assert.equal(csv(compareFiles(cal(), cal())).trimEnd().split("\r\n").length, 1);
});

test("CSV quotes cells and neutralizes formulas, text output strips terminal controls", () => {
  const e = ev("UID:1", "DTSTART:20260301T130000Z", 'SUMMARY:=SUM(1\\,2)"', "LOCATION:  @x\u001b[0m");
  const report = compareFiles(cal(e), cal());
  const output = csv(report);
  assert.ok(output.includes('"\u0027=SUM(1,2)"""'));
  assert.ok(output.includes('"\u0027  @x'));
  assert.doesNotMatch(textReport(report, "en"), /\u001b/);
});

test("display uses local dates for timed events and inclusive labels for all-day spans", () => {
  const report = compare(demo);
  const allDay = report.rows.find(row => row.before?.allDay)?.before;
  assert.ok(allDay);
  assert.deepEqual(when(allDay, "Pacific/Honolulu", "en"),
    { date: "2027-03-19 – 2027-03-20", time: "All day" });
  const shifted = report.rows.find(row => row.kind === "shifted")!;
  assert.equal(delta(shifted, "en"), "+60 min");
  assert.equal(when(shifted.after!, "America/New_York", "zh").time, "10:00–11:30");
});
