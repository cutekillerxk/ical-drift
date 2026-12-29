import type { Instance, Notice, Report, Row } from "./model.ts";
import { exceptionLocation, kindText, noticeText, sideText, word } from "./words.ts";
import type { Lang } from "./words.ts";

const formatters = new Map<string, Intl.DateTimeFormat>();
export function localParts(iso: string, zone: string) {
  if (!iso.includes("T")) return { date: iso, time: "" };
  let fmt = formatters.get(zone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
    });
    formatters.set(zone, fmt);
  }
  const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map(part => [part.type, part.value]));
  const date = `${p.year.padStart(4, "0")}-${p.month}-${p.day}`;
  const time = `${p.hour}:${p.minute}` + (p.second === "00" ? "" : ":" + p.second);
  return { date, time };
}

export function shiftDate(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86_400_000).toISOString().slice(0, 10);
}

export function currentWindow(zone: string) {
  const from = localParts(new Date().toISOString(), zone).date;
  return { from, to: shiftDate(from, 89), zone, suggest: true };
}

export function when(item: Instance, zone: string, lang: Lang) {
  const a = localParts(item.start, zone);
  const b = localParts(item.end, zone);
  if (item.allDay) {
    const lastDay = shiftDate(item.end, -1);
    const date = a.date === lastDay ? a.date : a.date + " – " + lastDay;
    return { date, time: word(lang, ["All day", "全天"]) };
  }
  let time = a.time;
  if (item.end !== item.start) {
    time += a.date === b.date ? "–" + b.time : " – " + b.date + " " + b.time;
  }
  return { date: a.date, time };
}

export function delta(row: Row, lang: Lang) {
  const value = row.deltaDays ?? row.deltaSeconds;
  if (value === undefined) return "";
  const sign = value > 0 ? "+" : "−";
  const n = Math.abs(value);
  if (row.deltaDays !== undefined) return sign + n + word(lang, [n === 1 ? " day" : " days", " 天"]);
  if (n >= 7200 && n % 3600 === 0) return sign + n / 3600 + word(lang, [" h", " 小时"]);
  if (n % 60 === 0) return sign + n / 60 + word(lang, [" min", " 分钟"]);
  return sign + n + word(lang, [" s", " 秒"]);
}

export function noticeLabel(n: Notice, lang: Lang) {
  const side = word(lang, sideText[n.side]);
  const which = n.event ? ` #${n.event}` + (n.title ? " " + n.title : "") : "";
  const extra = n.detail ? " (" + n.detail + ")" : "";
  const label = `${side}${which} · ${word(lang, noticeText[n.code])}${extra}`;
  const d = n.allDayEnd;
  if (!d) return label;
  const lines = [label, `DTSTART = DTEND = ${d.date}`];
  if (d.oneDayEnd) lines.push(lang === "zh" ? `若只占一天，结束日期应为 ${d.oneDayEnd}`
    : `For one day, end on ${d.oneDayEnd}`);
  if (d.other) {
    const other = word(lang, sideText[n.side === "before" ? "after" : "before"]);
    lines.push(`${other} #${d.other.event} · ${d.other.start} → ${d.other.end}`);
  }
  return lines.join(" · ");
}

export function withoutText(report: Report): Report {
  const trim = (i: Instance | null) => i && { ...i, title: "", location: "" };
  return {
    ...report,
    rows: report.rows.map(row => ({ ...row, before: trim(row.before), after: trim(row.after) })),
    notices: report.notices.map(n => ({
      side: n.side, code: n.code, skipped: n.skipped, event: n.event,
      ...(n.allDayEnd ? { allDayEnd: n.allDayEnd } : {}),
    })),
  };
}

// Prefix spreadsheet formulas even when preceded by whitespace or control characters.
function csvValue(value: number | string | undefined) {
  let text = String(value ?? "").replaceAll("\0", "");
  if (typeof value === "string" && /^[\s\u0000-\u001f]*[=+@\-＝＋＠－]/u.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
}

export function csv(report: Report) {
  const cols = ["event", "title", "location", "start", "end", "zone", "original_slot"];
  const header = ["kind", "pairing", "fields", "delta_seconds", "delta_days", "duplicate",
    ...cols.map(k => "before_" + k), ...cols.map(k => "after_" + k),
    "skipped_events_before", "skipped_events_after"];
  const values = (i: Instance | null) => i
    ? [i.event, i.title, i.location, i.start, i.end, i.zone ?? "date", i.original]
    : Array(cols.length).fill("");
  const lines = report.rows.map(row => [
    row.kind, row.pairing, row.fields.join("|"), row.deltaSeconds, row.deltaDays, row.duplicate,
    ...values(row.before), ...values(row.after), report.before.skipped, report.after.skipped,
  ].map(csvValue).join(","));
  if (!lines.length && (report.before.skipped || report.after.skipped)) {
    lines.push(["summary", ...Array(header.length - 3).fill(""),
      report.before.skipped, report.after.skipped].map(csvValue).join(","));
  }
  return [header.join(","), ...lines, ""].join("\r\n");
}

function safe(text: string): string {
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, " ");
}

export function textReport(r: Report, lang: Lang, showSame = false) {
  const { from, to, zone } = r.window;
  const lines = [
    `iCal Drift   ${from} … ${to}   ${zone}`,
    `${word(lang, sideText.before)} ${r.before.occurrences}   ${word(lang, sideText.after)} ${r.after.occurrences}`,
    Object.entries(r.totals).map(([k, n]) => word(lang, kindText[k as Row["kind"]]) + " " + n).join("   "),
  ];
  if (r.notices.length) {
    lines.push("", word(lang, ["Skipped VEVENT records", "跳过的 VEVENT 记录"]) + " " + (r.before.skipped + r.after.skipped));
    for (const n of r.notices) lines.push("! " + safe(noticeLabel(n, lang)));
  }
  for (const row of r.rows) {
    if (!showSame && row.kind === "same" && !row.duplicate) continue;
    const label = delta(row, lang);
    const tag = `[${word(lang, kindText[row.kind])}${label ? " " + label : ""}]`;
    const extra = [row.pairing, ...row.fields, ...(row.duplicate ? ["duplicate=" + row.duplicate] : [])];
    lines.push("", tag + " " + extra.join(" · "));
    for (const side of ["before", "after"] as const) {
      const item = row[side];
      if (!item) continue;
      const { date, time } = when(item, zone, lang);
      const room = item.locationUnspecified ? word(lang, exceptionLocation) : item.location;
      const detail = [item.title, room].filter(Boolean).map(safe).join(" · ");
      lines.push(`  ${word(lang, sideText[side])} #${item.event}  ${date} ${time}  ${detail}`.trimEnd());
    }
  }
  return lines.join("\n") + "\n";
}
