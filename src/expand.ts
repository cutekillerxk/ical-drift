import { RRuleTemporal } from "rrule-temporal";
import { Temporal } from "temporal-polyfill";
import { properties, single, Unsupported, value } from "./calendar.ts";
import type { Calendar, Event } from "./calendar.ts";
import { LIMITS, Problem } from "./model.ts";
import type { Instance } from "./model.ts";
import { checkKind, durationOf, endOf, oneStamp, stamps, toISO, within } from "./time.ts";
import type { Duration, Stamp, Window } from "./time.ts";

const ruleKeys = new Set([
  "FREQ", "UNTIL", "COUNT", "INTERVAL", "BYSECOND", "BYMINUTE", "BYHOUR", "BYDAY",
  "BYMONTHDAY", "BYYEARDAY", "BYWEEKNO", "BYMONTH", "BYSETPOS", "WKST",
]);

// A parser may silently drop invalid BY* values and then generate perfectly
// plausible but wrong meetings. Check all values before passing the rule on.
const numericRanges = new Map<string, [min: number, max: number, signed: boolean]>([
  ["BYSECOND", [0, 59, false]], ["BYMINUTE", [0, 59, false]], ["BYHOUR", [0, 23, false]],
  ["BYMONTHDAY", [1, 31, true]], ["BYYEARDAY", [1, 366, true]], ["BYWEEKNO", [1, 53, true]],
  ["BYMONTH", [1, 12, false]], ["BYSETPOS", [1, 366, true]],
]);
const weekday = /^(?:MO|TU|WE|TH|FR|SA|SU)$/;

function checkToken(key: string, token: string, allDay: boolean) {
  const reject = () => { throw new Unsupported("rule", key); };
  if (allDay && ["BYSECOND", "BYMINUTE", "BYHOUR"].includes(key)) reject();
  const range = numericRanges.get(key);
  if (range) {
    const [min, max, signed] = range;
    for (const element of token.split(",")) {
      const digits = signed ? /^[+-]?\d+$/ : /^\d+$/;
      if (!digits.test(element) || Math.abs(+element) < min || Math.abs(+element) > max) reject();
    }
  }
  if (key === "WKST" && !weekday.test(token)) reject();
  if (key === "BYDAY") {
    for (const element of token.split(",")) {
      const ordinal = element.slice(0, -2);
      if (!weekday.test(element.slice(-2)) || (ordinal &&
        (!/^[+-]?\d{1,2}$/.test(ordinal) || !+ordinal || Math.abs(+ordinal) > 53))) reject();
    }
  }
  if (key === "UNTIL") {
    if (allDay && /^\d{8}$/.test(token)) Temporal.PlainDate.from(token);
    else if (!allDay && /^\d{8}T\d{4}[0-5]\dZ?$/.test(token)) Temporal.PlainDateTime.from(token.replace(/Z$/, ""));
    else reject();
  }
  if (key === "FREQ") {
    if (["MINUTELY", "SECONDLY"].includes(token) || (allDay && token === "HOURLY")) {
      throw new Unsupported("frequency");
    }
    if (!["HOURLY", "DAILY", "WEEKLY", "MONTHLY", "YEARLY"].includes(token)) reject();
  }
}

function ruleFor(line: string, start: Stamp) {
  const raw = line.toUpperCase();
  if (raw.length > 2048 || !/^RRULE:[0-9A-Z,;=+-]+$/.test(raw)) throw new Unsupported("rule");
  const parts = new Map<string, string>();
  for (const chunk of raw.slice(6).split(";")) {
    const [key, token, extra] = chunk.split("=");
    if (extra !== undefined || !token || !ruleKeys.has(key) || parts.has(key)) {
      throw new Unsupported("rule");
    }
    if ((key === "INTERVAL" || key === "COUNT") && (!/^\d+$/.test(token) || +token < 1 || +token > 2_147_483_647)) {
      throw new Unsupported("rule");
    }
    checkToken(key, token, start.zone === null);
    parts.set(key, token);
  }
  if (!parts.has("FREQ") || (parts.has("COUNT") && parts.has("UNTIL"))) throw new Unsupported("rule");

  const day = start.time.toPlainDate().toString().replaceAll("-", "");
  const clock = start.time.toPlainTime().toString({ smallestUnit: "second" }).replaceAll(":", "");
  let first = `DTSTART;VALUE=DATE:${day}`;
  if (start.zone === "UTC") first = `DTSTART:${day}T${clock}Z`;
  else if (start.zone === "floating") first = `DTSTART:${day}T${clock}`;
  else if (start.zone !== null) first = `DTSTART;TZID=${start.zone}:${day}T${clock}`;
  const create = (spec: string) => new RRuleTemporal({
    rruleString: `${first}\n${spec}`,
    tzid: start.time.timeZoneId,
    temporal: Temporal,
    strict: true,
    maxIterations: 50_000,
    maxCandidateEvaluations: 50_000,
  });

  const local = start.gapLocal;
  const serialize = () => "RRULE:" + [...parts].map(([k, v]) => k + "=" + v).join(";");
  if (local) {
    // The resolved first instant can have a different clock reading. Validate
    // its calendar pattern separately from the original wall-time filters.
    if (parts.get("FREQ") === "HOURLY" || parts.has("BYSETPOS")
      || !local.toPlainDate().equals(start.time.toPlainDate())) throw new Unsupported("gap-rule");
    const filters = { BYHOUR: local.hour, BYMINUTE: local.minute, BYSECOND: local.second };
    for (const [key, value] of Object.entries(filters)) {
      const token = parts.get(key);
      if (token?.includes(",")) throw new Unsupported("gap-rule");
      if (token && +token !== value) throw new Unsupported("rule", "DTSTART");
      parts.delete(key);
    }
  }

  // RFC 5545 §3.8.5.3 leaves a series undefined if its first date falls
  // outside the recurrence pattern. Avoid inserting an extra start.
  const rule = create(local ? serialize() : raw);
  const instant = new Date(start.time.epochMilliseconds);
  if (!rule.between(instant, instant, true).length) throw new Unsupported("rule", "DTSTART");
  if (!local) return rule;

  // RFC 5545 §§3.3.5, 3.3.10. slotsFor adds the explicit gap DTSTART once,
  // using the pre-gap offset. The generator skips nonexistent local times,
  // so count that first start here and restore the written clock for the rest.
  const count = parts.get("COUNT");
  if (count && +count === 1) return undefined;
  if (count) parts.set("COUNT", String(+count - 1));
  parts.set("BYHOUR", String(local.hour));
  parts.set("BYMINUTE", String(local.minute));
  parts.set("BYSECOND", String(local.second));
  return create(serialize());
}

function slotsFor(master: Event, start: Stamp, calendar: Calendar, window: Window) {
  const ruleLine = single(master, "rrule");
  const extras = properties(master, "rdate");
  const recurring = !!ruleLine || extras.length > 0;
  const slots = new Map<string, Stamp>();
  const excluded = new Set<string>();
  const explicit = new Set([toISO(start)]);
  let rule: RRuleTemporal | undefined;
  const add = (slot: Stamp) => {
    checkKind(start, slot);
    if (within(slot, window)) {
      // A UTC RDATE can repeat a wall-clock slot. Keep the series zone for
      // nominal durations such as P1D, which can span 23 or 25 hours.
      const key = toISO(slot);
      if (!slots.has(key)) slots.set(key, slot);
    }
    if (slots.size > LIMITS.occurrences) throw new Problem("occurrences", calendar.side);
  };
  add(start);
  if (properties(master, "exrule").length) throw new Unsupported("rule", "EXRULE");
  if (ruleLine) {
    const [from, end] = start.zone === null ? window.days : window.timed;
    try {
      rule = ruleFor(ruleLine, start);
      const generated = rule?.between(new Date(from), new Date(end - 1), true) ?? [];
      for (const time of generated) add({ time, zone: start.zone });
    } catch (error) {
      if (error instanceof Unsupported || error instanceof Problem) throw error;
      throw new Unsupported("rule");
    }
  }
  for (const line of extras) {
    for (const stamp of stamps(line, calendar, window)) {
      add(stamp);
      if (!within(stamp, window)) explicit.add(toISO(stamp));
    }
  }
  for (const line of properties(master, "exdate")) {
    for (const stamp of stamps(line, calendar, window)) {
      checkKind(start, stamp);
      excluded.add(toISO(stamp));
    }
  }
  for (const key of excluded) slots.delete(key);
  // An override may enter a narrow window from an earlier or later slot.
  // Check that single original instant without widening the expansion range.
  const includesOutside = (original: Stamp, key: string) => {
    if (explicit.has(key)) return true;
    if (!rule) return false;
    const date = new Date(original.time.epochMilliseconds);
    try { return rule.between(date, date, true).length > 0; }
    catch { throw new Unsupported("rule"); }
  };
  return { recurring, slots, excluded, includesOutside };
}

function cancelled(event: Event): boolean {
  return value(event, "status")?.toUpperCase() === "CANCELLED";
}

/** Expand a UID group atomically. A bad override excludes its entire group from both sides. */
export function expand(group: Event[], calendar: Calendar, window: Window): Instance[] {
  if (group[0].properties.has("non-gregorian")) throw new Unsupported("calendar-scale");
  const masters = group.filter(e => !e.properties.has("recurrence-id"));
  if (!masters.length) throw new Unsupported("detached");
  if (masters.length > 1) throw new Unsupported("duplicate");
  const master = masters[0];
  if (cancelled(master)) return [];
  const start = oneStamp(single(master, "dtstart"), calendar, window);
  const duration = durationOf(master, start, calendar, window);
  const title = value(master, "summary") ?? "";
  const location = value(master, "location") ?? "";
  const { recurring, slots, excluded, includesOutside } = slotsFor(master, start, calendar, window);
  const allDay = start.zone === null;
  const result: Instance[] = [];
  const add = (slot: Stamp, anchor: string, length: Duration, event: Event) => {
    if (!within(slot, window)) return;
    if (result.length >= LIMITS.occurrences) throw new Problem("occurrences", calendar.side);
    // Compare the exception's own venue. Falling back to the master here
    // hides a room that disappeared from just one exported occurrence.
    const venue = event === master ? location : value(event, "location") ?? "";
    result.push({
      event: event.index, series: master.index,
      title: event === master ? title : value(event, "summary") ?? title,
      location: venue,
      ...(location && !venue && { locationUnspecified: true as const }),
      start: toISO(slot), end: endOf(slot, length), allDay, zone: slot.zone,
      ...(recurring && { original: anchor }),
    });
  };

  // A moved instance can enter the window even if its original date is outside.
  const overridden = new Set<string>();
  for (const event of group) {
    if (event === master) continue;
    if (!recurring || event.properties.has("rrule") || event.properties.has("rdate")
      || event.properties.has("exdate")) throw new Unsupported("exception");
    const original = oneStamp(single(event, "recurrence-id"), calendar, window);
    checkKind(start, original);
    const anchor = toISO(original);
    if (overridden.has(anchor)) throw new Unsupported("duplicate");
    overridden.add(anchor);
    const inSeries = slots.delete(anchor);
    if (cancelled(event)) continue;
    if (excluded.has(anchor) || (within(original, window) && !inSeries)) throw new Unsupported("exception");
    const moved = oneStamp(single(event, "dtstart"), calendar, window);
    checkKind(start, moved);
    if (!inSeries && within(moved, window) && !includesOutside(original, anchor)) {
      throw new Unsupported("exception");
    }
    add(moved, anchor, durationOf(event, moved, calendar, window, duration), event);
  }
  for (const [key, slot] of slots) add(slot, key, duration, master);
  return result;
}
