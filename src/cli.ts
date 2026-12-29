#!/usr/bin/env node
import { open } from "node:fs/promises";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";
import { run } from "./compare.ts";
import { demo } from "./demo.ts";
import { csv, currentWindow, textReport, withoutText } from "./format.ts";
import { decode, LIMITS, Problem, VERSION } from "./model.ts";
import type { Reply, Request, Side } from "./model.ts";
import { problemText, sideText, word } from "./words.ts";
import type { Lang } from "./words.ts";

const runtime = `Node ${process.versions.node} · ICU ${process.versions.icu ?? "?"} · tzdata ${process.versions.tz ?? "?"}`;
const usage = `iCal Drift · Compare occurrences in two calendar exports

  ical-drift BEFORE.ics AFTER.ics [options]
  ical-drift --demo [options]

  --from YYYY-MM-DD    First day included (default today)
  --to YYYY-MM-DD      Last day included (default 89 days after --from)
  --zone IANA          Display zone and interpretation of floating times
                       (default system time zone)
  --strict-uid         Do not suggest pairings across different UIDs
  --format FORMAT      text (default), json or csv
  --show-same          Include unchanged meetings in text output
  --redact             Remove titles, places and notice details; dates remain
  --lang en|zh         Language for headings and diagnostics
  --check              Return 1 if any differences need review
  --demo               Use the bundled March 2027 example in New York
  --version, -v        Show the app, Node, ICU and time zone data versions
  --help, -h           Show help

The window selects occurrence start dates. CSV uses UTC or date-only values.
JSON includes every row and notice. Exit 2 indicates an input or process
error. Exit 3 indicates a partial report with excluded records.
`;

async function read(path: string, side: Side) {
  try {
    const handle = await open(path, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) throw new Problem("read", side);
      if (stat.size > LIMITS.bytes) throw new Problem("bytes", side);
      const bytes = Buffer.alloc(stat.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      if (offset !== stat.size) throw new Problem("read", side);
      return decode(bytes.subarray(0, offset), side);
    } finally { await handle.close(); }
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem("read", side);
  }
}

function isolated(request: Request): Promise<Reply> {
  return new Promise(resolve => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: request, resourceLimits: { maxOldGenerationSizeMb: 512 },
    });
    let done = false;
    const timer = setTimeout(() => finish({ error: "timeout" }), LIMITS.timeoutMs);
    function finish(reply: Reply) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      void worker.terminate();
      resolve(reply);
    }
    worker.once("message", finish);
    worker.once("error", () => finish({ error: "internal" }));
    worker.once("exit", () => finish({ error: "internal" }));
  });
}

function args() {
  return parseArgs({
    allowPositionals: true,
    options: {
      from: { type: "string" }, to: { type: "string" }, zone: { type: "string" },
      "strict-uid": { type: "boolean" }, "show-same": { type: "boolean" },
      format: { type: "string", default: "text" }, lang: { type: "string", default: "en" },
      redact: { type: "boolean" }, demo: { type: "boolean" }, check: { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
}

async function main() {
  let flags: ReturnType<typeof args>;
  try { flags = args(); }
  catch { process.stderr.write(usage); return 2; }
  const { values: v, positionals } = flags;
  if (v.help) { process.stdout.write(usage); return 0; }
  if (v.version) { process.stdout.write(`iCal Drift ${VERSION} · ${runtime}\n`); return 0; }
  if ((v.demo ? positionals.length !== 0 : positionals.length !== 2)
    || !["text", "json", "csv"].includes(v.format) || !["en", "zh"].includes(v.lang)) {
    process.stderr.write(usage);
    return 2;
  }

  const lang: Lang = v.lang === "zh" ? "zh" : "en";
  try {
    const zone = v.zone?.trim() ?? (v.demo ? demo.options.zone : Intl.DateTimeFormat().resolvedOptions().timeZone);
    let defaultDates;
    try { defaultDates = v.demo ? demo.options : currentWindow(zone); }
    catch { throw new Problem("zone"); }
    const from = v.from ?? defaultDates.from;
    let to = v.to ?? defaultDates.to;
    if (v.from && !v.to && !v.demo) {
      const date = Date.parse(v.from);
      if (!Number.isFinite(date)) throw new Problem("dates");
      to = new Date(date + 89 * 86_400_000).toISOString().slice(0, 10);
    }
    const reply = await isolated({
      before: v.demo ? demo.before : await read(positionals[0], "before"),
      after: v.demo ? demo.after : await read(positionals[1], "after"),
      options: { from, to, zone, suggest: !v["strict-uid"] },
    });
    if ("error" in reply) throw new Problem(reply.error, reply.side);
    const r = v.redact ? withoutText(reply.report) : reply.report;
    if (v.format === "json") process.stdout.write(JSON.stringify(r, null, 2) + "\n");
    else if (v.format === "csv") process.stdout.write(csv(r));
    else process.stdout.write(textReport(r, lang, v["show-same"]) + "\n" + runtime + "\n");
    if (r.before.skipped + r.after.skipped > 0) {
      process.stderr.write(word(lang, [
        "Incomplete comparison. See the notices in the text or JSON report.\n",
        "比对不完整，请查看文本或 JSON 报告里的提示。\n",
      ]));
      return 3;
    }
    if (v.check && r.rows.length !== r.totals.same) return 1;
    return 0;
  } catch (error) {
    const e = error instanceof Problem ? error : new Problem("internal");
    const which = e.side ? word(lang, sideText[e.side]) + " · " : "";
    process.stderr.write("iCal Drift · " + which + word(lang, problemText[e.code]) + "\n");
    return 2;
  }
}

if (isMainThread) {
  process.stdout.on("error", error => {
    if (error.code !== "EPIPE") process.exitCode = 2;
  });
  process.exitCode = await main();
} else {
  parentPort!.postMessage(run(workerData as Request));
}
