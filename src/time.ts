import { Temporal } from "temporal-polyfill";
import { info, parseLine, single, Unsupported, value } from "./calendar.ts";
import type { Calendar, Event } from "./calendar.ts";
import { LIMITS, Problem } from "./model.ts";
import type { Options } from "./model.ts";
import { windowsZones } from "./windows.ts";

export interface Window {
  options: Required<Options>;
  timed: [number, number];
  days: [number, number];
}

export interface Stamp {
  time: Temporal.ZonedDateTime;
  /** null = all-day, "floating" = interpreted in the selected display zone. */
  zone: string | null;
  /** The wall time entered in a gap, before conversion to an actual instant. */
  gapLocal?: Temporal.PlainDateTime;
}

const dayFormat = /^\d{4}-\d{2}-\d{2}$/;
const dateTimeFormat = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:[0-5]\dZ?$/;

export function createWindow(options: Options): Window {
  const zone = options.zone.trim();
  if (!validZone(zone)) throw new Problem("zone");
  try {
    if (!dayFormat.test(options.from) || !dayFormat.test(options.to)) throw new Error();
    const from = Temporal.PlainDate.from(options.from);
    const to = Temporal.PlainDate.from(options.to).add({ days: 1 });
    const length = from.until(to).days;
    if (length < 1 || length > LIMITS.days) throw new Error();
    const bounds = (tz: string): [number, number] =>
      [from.toZonedDateTime(tz).epochMilliseconds, to.toZonedDateTime(tz).epochMilliseconds];
    return {
      options: { from: options.from, to: options.to, zone, suggest: options.suggest ?? true },
      timed: bounds(zone),
      // Dates have no time zone. UTC is only a numeric coordinate for day arithmetic.
      days: bounds("UTC"),
    };
  } catch { throw new Problem("dates"); }
}

function validZone(zone: string): boolean {
  if (!/^[A-Za-z][\w+./-]{0,100}$/.test(zone)) return false;
  try { Temporal.Instant.fromEpochMilliseconds(0).toZonedDateTimeISO(zone); return true; }
  catch { return false; }
}

export function toISO(stamp: Stamp): string {
  return stamp.zone === null ? stamp.time.toPlainDate().toString()
    : stamp.time.toInstant().toString({ smallestUnit: "second" });
}

export function within(stamp: Stamp, window: Window): boolean {
  const [from, end] = stamp.zone === null ? window.days : window.timed;
  const ms = stamp.time.epochMilliseconds;
  return from <= ms && ms < end;
}

function parseStamp(raw: unknown, type: string, tzid: string | undefined, calendar: Calendar, window: Window): Stamp {
  if (type === "period") throw new Unsupported("period");
  if (typeof raw !== "string") throw new Unsupported("invalid-date");
  if (type === "date" && dayFormat.test(raw) && !tzid) {
    return { time: Temporal.PlainDate.from(raw).toZonedDateTime("UTC"), zone: null };
  }
  if (type !== "date-time" || !dateTimeFormat.test(raw)) throw new Unsupported("invalid-date");
  if (raw.endsWith("Z")) {
    if (tzid) throw new Unsupported("invalid-date");
    return { time: Temporal.Instant.from(raw).toZonedDateTimeISO("UTC"), zone: "UTC" };
  }
  const mapped = tzid && tzid !== "UTC" && windowsZones.get(tzid);
  if (mapped) info(calendar, "windows");
  const zone = mapped || tzid || window.options.zone;
  if (tzid !== undefined && (!tzid || !validZone(zone))) throw new Unsupported("unknown-zone", tzid);
  if (!tzid) info(calendar, "floating");
  const local = Temporal.PlainDateTime.from(raw);
  const time = local.toZonedDateTime(zone);
  // Explicit timestamps follow RFC 5545's first fold / pre-gap offset convention.
  try { local.toZonedDateTime(zone, { disambiguation: "reject" }); }
  catch {
    info(calendar, "dst-edge");
    // A fall-back fold also fails "reject", but keeps the written clock time.
    if (!local.equals(time.toPlainDateTime())) {
      return { time, zone: tzid ? zone : "floating", gapLocal: local };
    }
  }
  return { time, zone: tzid ? zone : "floating" };
}

function rawValue(line: string): string {
  // TZID and extension parameters can contain a colon inside a quoted string.
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (!quoted && line[i] === ":") return line.slice(i + 1);
  }
  throw new Unsupported("invalid-date");
}

export function stamps(line: string, calendar: Calendar, window: Window): Stamp[] {
  const [, params, type, ...values] = parseLine(line);
  if (params.range !== undefined) throw new Unsupported("range");
  if (type === "period") throw new Unsupported("period");
  // Some parsers quietly normalize truncated or malformed timestamps.
  const tokens = rawValue(line).split(",");
  const valid = type === "date" ? /^\d{8}$/ : /^\d{8}T\d{6}Z?$/;
  if (tokens.length !== values.length || !tokens.every(v => valid.test(v))) {
    throw new Unsupported("invalid-date");
  }
  try { return values.map(v => parseStamp(v, type, params.tzid, calendar, window)); }
  catch (error) {
    if (error instanceof Unsupported) throw error;
    throw new Unsupported("invalid-date");
  }
}

export function oneStamp(line: string | undefined, calendar: Calendar, window: Window): Stamp {
  if (!line) throw new Unsupported("invalid-date");
  const values = stamps(line, calendar, window);
  if (values.length !== 1) throw new Unsupported("invalid-date");
  return values[0];
}

export function checkKind(first: Stamp, other: Stamp): void {
  if ((first.zone === null) !== (other.zone === null)) throw new Unsupported("invalid-date");
}

export type Duration = Temporal.DurationLike;

export function durationOf(
  event: Event, start: Stamp, calendar: Calendar, window: Window, fallback?: Duration,
): Duration {
  const endLine = single(event, "dtend");
  const raw = value(event, "duration");
  if (endLine && raw !== undefined) throw new Unsupported("duration");
  if (endLine) {
    const end = oneStamp(endLine, calendar, window);
    checkKind(start, end);
    const ms = end.time.epochMilliseconds - start.time.epochMilliseconds;
    if (start.zone === null && ms === 0) {
      // RFC 5545 `3.6.1 and `3.8.2.2. Explicit DTEND is exclusive.
      // Do not turn a malformed all-day record into a silently matched day.
      const issue = new Unsupported("all-day-end");
      issue.source = event.index;
      issue.allDayEnd = { date: toISO(start) };
      const next = start.time.toPlainDate().add({ days: 1 }).toString();
      if (dayFormat.test(next)) issue.allDayEnd.oneDayEnd = next;
      throw issue;
    }
    if (ms < 0) throw new Unsupported("duration");
    // DTEND is an exact elapsed time. A DURATION expressed in days is nominal.
    return start.zone === null ? { days: ms / 86_400_000 } : { seconds: ms / 1000 };
  }
  if (raw !== undefined) {
    if (!/^\+?P(?:\d+W|(?:\d+D)?(?:T(?:\d+H)?(?:\d+M)?(?:\d+S)?)?)$/.test(raw)
      || (start.zone === null && raw.includes("T"))) throw new Unsupported("duration");
    try {
      const duration = Temporal.Duration.from(raw);
      if (duration.sign <= 0) throw new Error();
      return duration;
    } catch { throw new Unsupported("duration"); }
  }
  return fallback ?? (start.zone === null ? { days: 1 } : { seconds: 0 });
}

export function endOf(start: Stamp, duration: Duration): string {
  try { return toISO({ ...start, time: start.time.add(duration) }); }
  catch { throw new Unsupported("duration"); }
}
