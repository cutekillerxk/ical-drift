export const VERSION = "0.3.0";

export const LIMITS = {
  bytes: 10 * 1024 * 1024,
  events: 12_000,
  occurrences: 25_000,
  days: 732,
  timeoutMs: 20_000,
} as const;

export type Side = "before" | "after";

export interface Options {
  /** Inclusive start and end dates in the selected IANA time zone. */
  from: string;
  to: string;
  zone: string;
  suggest?: boolean;
}

export type Request = { before: string; after: string; options: Options };

export type ProblemCode =
  | "calendar" | "dates" | "zone" | "bytes" | "events" | "occurrences"
  | "encoding" | "timeout" | "internal" | "read";

export class Problem extends Error {
  code: ProblemCode;
  side?: Side;

  constructor(code: ProblemCode, side?: Side) {
    super(code);
    this.code = code;
    this.side = side;
  }
}

export type NoticeCode =
  | "no-id" | "duplicate" | "detached" | "invalid-date" | "unknown-zone"
  | "rule" | "range" | "duration" | "invalid-event" | "frequency" | "period"
  | "floating" | "embedded" | "counterpart" | "empty" | "calendar-scale"
  | "exception" | "dst-edge" | "gap-rule" | "windows" | "all-day-end";

export interface Notice {
  side: Side;
  code: NoticeCode;
  /** Number of VEVENTs left out, including related instances in the same group. */
  skipped: number;
  /** Index among VEVENTs, starting at 1, in the original export. */
  event?: number;
  title?: string;
  detail?: string;
  /** Equal DATE values on an excluded record. No inferred occurrence is added. */
  allDayEnd?: {
    date: string;
    /** Exclusive end only if a single day was intended. */
    oneDayEnd?: string;
    /** An unambiguous single all-day counterpart within the window. */
    other?: { event: number; start: string; end: string };
  };
}

export interface Instance {
  event: number;
  series: number;
  title: string;
  location: string;
  /** The series has a location but this exception states none. */
  locationUnspecified?: true;
  /** Dates (all-day) or UTC instants. All-day end dates are exclusive. */
  start: string;
  end: string;
  allDay: boolean;
  zone: string | null;
  /** Original slot before any RECURRENCE-ID override. */
  original?: string;
}

export const KINDS = ["shifted", "edited", "missing", "added", "review", "same"] as const;
export type Kind = (typeof KINDS)[number];
export type Pairing = "uid" | "slot" | "start" | "nearby" | "content" | "similar" | "none";
export type Field = "start" | "duration" | "title" | "location" | "allDay";

export interface Row {
  kind: Kind;
  pairing: Pairing;
  before: Instance | null;
  after: Instance | null;
  fields: Field[];
  deltaSeconds?: number;
  deltaDays?: number;
  /** More than one occurrence has the same time, title and location in this file. */
  duplicate?: Side | "both";
}

export interface FileCounts {
  events: number;
  skipped: number;
  occurrences: number;
}

export interface Report {
  schema: 1;
  window: Required<Options>;
  before: FileCounts;
  after: FileCounts;
  totals: Record<Kind, number>;
  rows: Row[];
  notices: Notice[];
}

export type Reply = { report: Report } | { error: ProblemCode; side?: Side };

export function decode(bytes: Uint8Array, side: Side): string {
  if (bytes.length > LIMITS.bytes) throw new Problem("bytes", side);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new Problem("encoding", side);
  }
}
