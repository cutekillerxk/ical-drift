import ICAL from "ical.js";
import { LIMITS, Problem } from "./model.ts";
import type { Notice, NoticeCode, Side } from "./model.ts";

export type Property = [name: string, params: Record<string, string>, type: string, ...values: unknown[]];
export interface Event {
  index: number;
  properties: Map<string, string[]>;
}

export interface Calendar {
  side: Side;
  count: number;
  groups: Map<string, Event[]>;
  notices: Notice[];
  info: Set<NoticeCode>;
}

export class Unsupported extends Error {
  code: NoticeCode;
  detail?: string;
  source?: number;
  allDayEnd?: Notice["allDayEnd"];

  constructor(code: NoticeCode, detail?: string) {
    super(code);
    this.code = code;
    this.detail = detail?.slice(0, 120);
  }
}

// Ignore payloads we never compare (attachments, descriptions, attendees, alarms).
// A broken value in one VEVENT can be isolated without discarding the whole file.
const fields = new Set([
  "dtstart", "dtend", "duration", "summary", "location", "uid", "status",
  "recurrence-id", "rrule", "rdate", "exdate", "exrule",
]);

export function properties(event: Event, name: string): string[] {
  return event.properties.get(name) ?? [];
}

export function single(event: Event, name: string): string | undefined {
  const lines = properties(event, name);
  if (lines.length > 1) throw new Unsupported("invalid-event", name.toUpperCase());
  return lines[0];
}

export function parseLine(line: string): Property {
  try {
    return ICAL.parse.property(line) as Property;
  } catch {
    throw new Unsupported("invalid-event");
  }
}

export function value(event: Event, name: string): string | undefined {
  const line = single(event, name);
  if (!line) return;
  const v = parseLine(line)[3];
  if (typeof v !== "string" || v.length > 2048) {
    throw new Unsupported("invalid-event", name.toUpperCase());
  }
  return v;
}

export function skip(calendar: Calendar, group: Event[], reason: Unsupported): Notice {
  const first = (reason.source && group.find(e => e.index === reason.source))
    || group.find(e => !e.properties.has("recurrence-id")) || group[0];
  let title: string | undefined;
  try { title = value(first, "summary"); } catch { /* the title itself may be invalid */ }
  const notice: Notice = {
    side: calendar.side, code: reason.code, skipped: group.length,
    event: first.index, title, detail: reason.detail,
  };
  if (reason.allDayEnd) notice.allDayEnd = reason.allDayEnd;
  calendar.notices.push(notice);
  return notice;
}

export function info(calendar: Calendar, code: NoticeCode): void {
  if (!calendar.info.has(code)) {
    calendar.info.add(code);
    calendar.notices.push({ side: calendar.side, code, skipped: 0 });
  }
}

export function readCalendar(text: string, side: Side): Calendar {
  if (new TextEncoder().encode(text).length > LIMITS.bytes) throw new Problem("bytes", side);
  const calendar: Calendar = { side, count: 0, groups: new Map(), notices: [], info: new Set() };
  const stack: string[] = [];
  let root = false;
  let event: Event | undefined;
  let nonGregorian = false;

  function accept(current: Event) {
    let uid: string | undefined;
    try { uid = value(current, "uid"); } catch { /* ambiguous IDs are never guessed */ }
    if (!uid?.trim()) return skip(calendar, [current], new Unsupported("no-id"));
    const group = calendar.groups.get(uid) ?? [];
    group.push(current);
    calendar.groups.set(uid, group);
  }

  // RFC 5545 §3.1: unfold exactly one leading whitespace character per continuation.
  const lines = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n").replace(/\n[ \t]/g, "");
  for (const line of lines.split("\n")) {
    if (!line.trim()) continue;
    const marker = /^(BEGIN|END):([\w-]+)\s*$/i.exec(line);
    if (marker) {
      const name = marker[2].toUpperCase();
      if (marker[1].toUpperCase() === "BEGIN") {
        if (stack.length === 0) {
          if (name !== "VCALENDAR" || root) throw new Problem("calendar", side);
          root = true;
        } else if (name === "VCALENDAR" || stack.length > 16) {
          throw new Problem("calendar", side);
        }
        if (name === "VEVENT") {
          if (stack.length !== 1) throw new Problem("calendar", side);
          if (++calendar.count > LIMITS.events) throw new Problem("events", side);
          event = { index: calendar.count, properties: new Map() };
        }
        if (name === "VTIMEZONE") info(calendar, "embedded");
        stack.push(name);
      } else {
        if (stack.pop() !== name) throw new Problem("calendar", side);
        if (name === "VEVENT" && event) { accept(event); event = undefined; }
      }
      continue;
    }

    if (!stack.length || !/^[\w.-]+[;:]/.test(line)) throw new Problem("calendar", side);
    if (stack.length === 1 && /^CALSCALE:/i.test(line) && !/^CALSCALE:GREGORIAN$/i.test(line)) {
      nonGregorian = true;
    }
    if (event && stack.at(-1) === "VEVENT") {
      const key = line.slice(0, line.search(/[;:]/)).toLowerCase();
      if (!fields.has(key)) continue;
      if (line.length > 128 * 1024) throw new Problem("bytes", side);
      const entries = properties(event, key);
      entries.push(line);
      event.properties.set(key, entries);
    }
  }
  if (!root || stack.length) throw new Problem("calendar", side);
  if (!calendar.count) info(calendar, "empty");
  if (nonGregorian) {
    // Keep the IDs for suppression of matching records on the opposite side.
    for (const group of calendar.groups.values()) group[0].properties.set("non-gregorian", []);
  }
  return calendar;
}
