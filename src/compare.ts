import { Temporal } from "temporal-polyfill";
import { readCalendar, skip, Unsupported } from "./calendar.ts";
import type { Calendar, Event } from "./calendar.ts";
import { expand } from "./expand.ts";
import { LIMITS, Problem } from "./model.ts";
import type { Instance, Notice, Pairing, Reply, Report, Request, Row } from "./model.ts";
import { createWindow } from "./time.ts";
import type { Window } from "./time.ts";

function lengthOf(item: Instance) {
  return Date.parse(item.end) - Date.parse(item.start);
}

function normalized(s: string) {
  return s.normalize("NFC").trim().replace(/\s+/g, " ");
}

function contentKey(item: Instance) {
  return JSON.stringify([normalized(item.title), normalized(item.location), item.start, item.end]);
}

function signature(item: Instance) {
  return JSON.stringify([normalized(item.title), normalized(item.location), lengthOf(item)]);
}

function groupBy(items: Iterable<Instance>, key: (item: Instance) => string) {
  const groups = new Map<string, Instance[]>();
  for (const item of items) {
    const id = key(item);
    const group = groups.get(id) ?? [];
    group.push(item);
    groups.set(id, group);
  }
  return groups;
}

function repeated(items: Iterable<Instance>) {
  const result = new Set<Instance>();
  for (const group of groupBy(items, contentKey).values()) {
    if (group.length > 1) for (const item of group) result.add(item);
  }
  return result;
}

type Pair = (before: Instance, after: Instance, pairing: Pairing) => void;

function exact(
  first: Iterable<Instance>, second: Iterable<Instance>, key: (item: Instance) => string,
  pair: Pair, pairing: Pairing,
) {
  const a = groupBy(first, key);
  const b = groupBy(second, key);
  for (const [slot, left] of a) {
    const right = b.get(slot);
    if (left.length === 1 && right?.length === 1) pair(left[0], right[0], pairing);
  }
}

// Find mutually unique neighbours in a bounded window without a quadratic join.
// A changed recurrence rule can shift every slot after a DST boundary by one hour.
function nearby(first: Iterable<Instance>, second: Iterable<Instance>, pair: Pair, pairing: Pairing) {
  const radius = 12 * 3_600_000;
  const sorted = (items: Iterable<Instance>) => Array.from(items).filter(item => !item.allDay)
    .map(item => ({ item, time: Date.parse(item.start) })).sort((x, y) => x.time - y.time);
  const a = sorted(first);
  const b = sorted(second);
  function candidates(source: typeof a, target: typeof b) {
    const unique = new Map<Instance, Instance>();
    let j = 0;
    for (const { item, time } of source) {
      while (j < target.length && target[j].time < time - radius) j++;
      if (j < target.length && target[j].time <= time + radius
        && (j + 1 === target.length || target[j + 1].time > time + radius)) {
        unique.set(item, target[j].item);
      }
    }
    return unique;
  }
  const left = candidates(a, b);
  const right = candidates(b, a);
  for (const [x, y] of left) if (right.get(y) === x) pair(x, y, pairing);
}

function difference(before: Instance, after: Instance, pairing: Pairing): Row {
  const row: Row = { before, after, pairing, fields: [], kind: "same" };
  if (before.allDay !== after.allDay) row.fields.push("allDay");
  if (before.start !== after.start) {
    row.fields.push("start");
    const delta = Date.parse(after.start) - Date.parse(before.start);
    if (before.allDay && after.allDay) row.deltaDays = delta / 86_400_000;
    if (!before.allDay && !after.allDay) row.deltaSeconds = delta / 1000;
  }
  if (lengthOf(before) !== lengthOf(after)) row.fields.push("duration");
  if (before.title !== after.title) row.fields.push("title");
  if (before.location !== after.location) row.fields.push("location");
  if (pairing === "content" || pairing === "similar") row.kind = "review";
  else if (row.fields.includes("start")) row.kind = "shifted";
  else if (row.fields.length) row.kind = "edited";
  return row;
}

function inspect(calendar: Calendar, group: Event[] | undefined, window: Window): Instance[] | Notice {
  if (!group) return [];
  try { return expand(group, calendar, window); }
  catch (error) {
    if (!(error instanceof Unsupported)) throw error;
    return skip(calendar, group, error);
  }
}

function standaloneEvent(group: Event[] | undefined) {
  return group?.length === 1 && !["rrule", "rdate", "exdate", "recurrence-id"].some(
    key => group[0].properties.has(key),
  );
}

// Include dates as diagnostic context only. Never infer a fix or match an
// exception to the one occurrence of a series visible in a narrow window.
function describeOther(issue: Notice, other: Instance[]) {
  if (!issue.allDayEnd || other.length !== 1 || !other[0].allDay || other[0].original) return;
  const { event, start, end } = other[0];
  issue.allDayEnd.other = { event, start, end };
}

function inventory(calendar: Calendar) {
  const all: Instance[] = [];
  const remaining = new Set<Instance>();
  const ids = new Map<Instance, string>();
  let characters = 0;
  const add = (group: Instance[], uid: string) => {
    for (const item of group) {
      characters += item.title.length + item.location.length;
      if (all.length >= LIMITS.occurrences || characters > 4_000_000) {
        throw new Problem("occurrences", calendar.side);
      }
      all.push(item);
      remaining.add(item);
      ids.set(item, uid);
    }
  };
  const counts = () => ({
    events: calendar.count, occurrences: all.length,
    skipped: calendar.notices.reduce((total, n) => total + n.skipped, 0),
  });
  return { all, remaining, ids, add, counts };
}

export function compare(request: Request): Report {
  const window = createWindow(request.options);
  const before = readCalendar(request.before, "before");
  const after = readCalendar(request.after, "after");
  const a = inventory(before);
  const b = inventory(after);
  const rows: Row[] = [];
  const pair: Pair = (x, y, type) => {
    a.remaining.delete(x);
    b.remaining.delete(y);
    rows.push(difference(x, y, type));
  };

  const uids = new Set([...before.groups.keys(), ...after.groups.keys()]);
  for (const uid of uids) {
    const left = before.groups.get(uid);
    const right = after.groups.get(uid);
    const x = inspect(before, left, window);
    const y = inspect(after, right, window);
    if (!Array.isArray(x) || !Array.isArray(y)) {
      // A parsing failure should not turn a real event into an apparent deletion.
      if (standaloneEvent(left) && standaloneEvent(right)) {
        if (!Array.isArray(x) && Array.isArray(y)) describeOther(x, y);
        if (!Array.isArray(y) && Array.isArray(x)) describeOther(y, x);
      }
      if (Array.isArray(x) && left) skip(before, left, new Unsupported("counterpart"));
      if (Array.isArray(y) && right) skip(after, right, new Unsupported("counterpart"));
      continue;
    }
    a.add(x, uid);
    b.add(y, uid);
    if (!x.length || !y.length) continue;
    if (x.length === 1 && y.length === 1 && !x[0].original && !y[0].original) {
      pair(x[0], y[0], "uid");
      continue;
    }
    exact(x, y, item => item.original ?? item.start, pair, "slot");
    const unpairedX = () => x.filter(item => a.remaining.has(item));
    const unpairedY = () => y.filter(item => b.remaining.has(item));
    exact(unpairedX(), unpairedY(), item => item.start, pair, "start");
    nearby(unpairedX(), unpairedY(), pair, "nearby");
  }

  if (window.options.suggest) {
    // Only consider IDs absent from the other export. A plausible title match is
    // a separate review item, never counted as a confirmed match.
    const eligibleX = () => [...a.remaining].filter(i => normalized(i.title) && !after.groups.has(a.ids.get(i)!));
    const eligibleY = () => [...b.remaining].filter(i => normalized(i.title) && !before.groups.has(b.ids.get(i)!));
    exact(eligibleX(), eligibleY(), contentKey, pair, "content");
    const left = groupBy(eligibleX(), signature);
    const right = groupBy(eligibleY(), signature);
    for (const [key, items] of left) {
      const candidates = right.get(key);
      if (candidates) nearby(items, candidates, pair, "similar");
    }
  }

  for (const item of a.remaining) {
    rows.push({ kind: "missing", pairing: "none", before: item, after: null, fields: [] });
  }
  for (const item of b.remaining) {
    rows.push({ kind: "added", pairing: "none", before: null, after: item, fields: [] });
  }

  const dupsA = repeated(a.all);
  const dupsB = repeated(b.all);
  const totals = { shifted: 0, edited: 0, missing: 0, added: 0, review: 0, same: 0 };
  const sortTimes = new Map<Row, number>();
  const dayCache = new Map<string, number>();
  for (const row of rows) {
    const dupeA = row.before && dupsA.has(row.before);
    const dupeB = row.after && dupsB.has(row.after);
    if (dupeA || dupeB) row.duplicate = dupeA && dupeB ? "both" : dupeA ? "before" : "after";
    totals[row.kind]++;
    const item = (row.before ?? row.after)!;
    if (item.allDay && !dayCache.has(item.start)) {
      dayCache.set(item.start, Temporal.PlainDate.from(item.start).toZonedDateTime(window.options.zone).epochMilliseconds);
    }
    sortTimes.set(row, dayCache.get(item.start) ?? Date.parse(item.start));
  }
  rows.sort((x, y) => sortTimes.get(x)! - sortTimes.get(y)!);
  return {
    schema: 1, window: window.options, before: a.counts(), after: b.counts(),
    totals, rows, notices: [...before.notices, ...after.notices],
  };
}

export function run(request: Request): Reply {
  try { return { report: compare(request) }; }
  catch (error) {
    if (error instanceof Problem) return { error: error.code, side: error.side };
    return { error: "internal" };
  }
}
