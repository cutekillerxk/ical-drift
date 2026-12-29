import { allDayDemo, demo } from "../demo.ts";
import { csv, currentWindow, withoutText } from "../format.ts";
import { LIMITS, Problem, VERSION, decode } from "../model.ts";
import type { Options, Reply, Report, Request, Side } from "../model.ts";
import { problemText, sideText, word } from "../words.ts";
import type { Lang } from "../words.ts";
import { readBytes } from "./file.ts";
import { icon, logo } from "./icons.ts";
import { escape as esc, help, timeline } from "./markup.ts";
import { renderReport } from "./report.ts";

declare const __WORKER_SCRIPT__: string;
declare const __LICENSES__: string;

const byId = (id: string) => document.getElementById(id)!;
const input = (id: string) => byId(id) as HTMLInputElement;
const dialog = byId("dialog") as HTMLDialogElement;
const github = "https://github.com/cutekillerxk/ical-drift";
const sides: Side[] = ["before", "after"];
const localZone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
const zones = [...new Set(["UTC", localZone, ...(Intl.supportedValuesOf?.("timeZone") ?? [])])];
const language = new URLSearchParams(location.search).get("lang");
let lang: Lang = language === "zh" || language === "en" ? language
  : navigator.language.startsWith("zh") ? "zh" : "en";
let files: Partial<Record<Side, File>> = {};
let options: Options = currentWindow(localZone);
let report: Report | null = null;
let sample: Request | undefined;
let active: AbortController | null = null;
const t = (en: string, zh: string) => lang === "zh" ? zh : en;

function fileSlot(side: Side) {
  const file = files[side];
  const name = word(lang, sideText[side]);
  const hint = file ? esc(file.name) : t("Drop an .ics file or ", "拖入 .ics 文件，或");
  const prompt = file
    ? (file.size / 1024).toLocaleString(lang, { maximumFractionDigits: 1 }) + " KiB · " + t("Replace", "重新选择")
    : t("browse", "浏览文件");
  return `<div class="slot ${file ? "selected" : ""}" data-side="${side}">
    <button type="button" data-action="pick-${side}" class="pick">
      <span class="file-icon">${icon(file ? "check" : "up", 22)}</span>
      <span class="file-info"><strong>${name}</strong>
        <span class="file-hint"><bdi>${hint}</bdi><span class="browse">${prompt}</span></span></span>
    </button>
    <input id="file-${side}" type="file" accept=".ics,text/calendar" hidden>
    ${file ? `<button type="button" data-action="clear-${side}" class="remove" aria-label="${t("Remove", "移除")} ${name}">${icon("close")}</button>` : ""}
  </div>`;
}

function home() {
  byId("main").innerHTML = `
    <section class="hero">
      <div class="intro">
        <h1>${t("Did your meetings <em>move?</em>", "日程迁移后，<em>时间变了吗？</em>")}</h1>
        <p>${t("Compare two .ics exports, meeting by meeting. Find missing dates, moved events and daylight saving shifts.", "逐次比对两份 .ics 日历，找出夏令时带来的时差、遗漏的日期和重复日程里的单次改动。")}</p>
        <div class="examples">
          <button data-action="demo" class="sample-button">${icon("demo", 16)} ${t("Try an example", "试用示例")}</button>
          <button data-action="all-day" class="text-link">${t("Check an all-day event", "核对全天日程")} ${icon("arrow", 15)}</button>
        </div>
      </div>
      ${timeline(lang)}
    </section>
    <form class="workspace" id="workspace" novalidate>
      <div class="workspace-title">
        <h2>${t("Compare calendars", "比对日历")}</h2>
        <span>${icon("lock", 16)} ${t("Files stay on your device", "文件仅在本机处理")}</span>
      </div>
      <div class="slots">
        ${fileSlot("before")}
        <button type="button" data-action="swap" class="swap" aria-label="${t("Swap files", "交换文件")}" title="${t("Swap files", "交换文件")}"
          ${!files.before && !files.after ? "disabled" : ""}>${icon("swap", 20)}</button>
        ${fileSlot("after")}
      </div>
      <div class="controls">
        <label>${t("From", "开始日期")}<input type="date" id="from" value="${esc(options.from)}"></label>
        <label>${t("Through", "结束日期（含）")}<input type="date" id="to" value="${esc(options.to)}"></label>
        <label class="zone-control">${t("Display time zone", "显示时区")}
          <input id="zone" list="zones" spellcheck="false" autocomplete="off" value="${esc(options.zone)}">
          <datalist id="zones">${zones.map(z => `<option value="${esc(z)}"></option>`).join("")}</datalist>
        </label>
        <button class="primary" type="submit" id="compare" ${!files.before || !files.after ? "disabled" : ""}>
          ${t("Compare", "开始比对")} ${icon("arrow", 18)}</button>
      </div>
      <div class="settings">
        <label><input type="checkbox" id="suggest" ${options.suggest ? "checked" : ""}>${t("Suggest matches when event IDs change", "标识变化时提示可能对应的日程")}</label>
        <span>${t("UTF-8 · 10 MiB per file · Up to 732 days", "UTF-8 · 每份 10 MiB · 最长 732 天")}</span>
      </div>
      <div id="problem" role="alert"></div>
    </form>
  `;
  for (const side of sides) {
    const field = input("file-" + side);
    const slot = field.parentElement!;
    field.addEventListener("change", () => pick(side, field.files));
    slot.addEventListener("dragover", e => { e.preventDefault(); slot.classList.add("drag"); });
    slot.addEventListener("dragleave", () => slot.classList.remove("drag"));
    slot.addEventListener("drop", e => {
      e.preventDefault();
      slot.classList.remove("drag");
      pick(side, e.dataTransfer?.files ?? null);
    });
  }
  input("zone").addEventListener("focus", () => input("zone").select());
  byId("workspace").addEventListener("input", () => {
    options = { from: input("from").value, to: input("to").value, zone: input("zone").value, suggest: input("suggest").checked };
    byId("problem").textContent = "";
  });
  byId("workspace").addEventListener("submit", e => {
    e.preventDefault();
    if (files.before && files.after) void compare();
  });
}

function draw() {
  document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
  document.title = t("iCal Drift · Compare two .ics calendars", "iCal Drift · 日历迁移比对");
  byId("header").innerHTML = `<div class="wrap">
    <button class="brand" data-action="home" aria-label="iCal Drift">${logo} iCal Drift</button>
    <nav>
      <button data-action="help">${t("How it works", "使用说明")}</button>
      <button data-action="language" lang="${t("zh-CN", "en")}">${icon("language", 17)} ${t("中文", "English")}</button>
      <a href="${github}" target="_blank" rel="noreferrer" aria-label="GitHub">${icon("github", 20)} <span>GitHub</span></a>
    </nav></div>`;
  if (report) renderReport(byId("main"), report, lang, !!sample);
  else home();
  const offline = location.protocol === "file:" ? `<span>${icon("check", 15)} ${t("Offline copy", "离线版")}</span>`
    : `<a download="ical-drift.html" href="./index.html">${icon("download", 15)} ${t("Save offline copy", "保存离线版")}</a>`;
  byId("footer").innerHTML = `<div class="wrap">
    <span>iCal Drift <span class="version">v${VERSION}</span></span>
    <nav>${offline}
      <a href="${github}#command-line" target="_blank" rel="noreferrer">${t("Command line", "命令行")}</a>
      <button data-action="licenses">${t("Licenses", "许可协议")}</button>
    </nav></div>`;
}

function pick(side: Side, selected: FileList | null) {
  if (!selected?.length) return;
  const file = selected[0];
  if (selected.length > 1 || file.size > LIMITS.bytes) {
    delete files[side];
    home();
    byId("problem").textContent = selected.length > 1 ? t("Choose one file for each side.", "每侧请选择一份文件。") : word(lang, problemText.bytes);
    return;
  }
  files[side] = file;
  home();
  const next = files.before && files.after ? "#compare" : `[data-action="pick-${files.before ? "after" : "before"}"]`;
  document.querySelector<HTMLElement>(next)?.focus({ preventScroll: true });
}

function openModal(content: string) {
  dialog.innerHTML = `<button data-action="dismiss" aria-label="${t("Close", "关闭")}" class="dismiss">${icon("close", 22)}</button>${content}`;
  dialog.setAttribute("aria-labelledby", "dialog-title");
  dialog.showModal();
}

async function read(file: File, side: Side, signal: AbortSignal) {
  try { return decode(new Uint8Array(await readBytes(file, signal)), side); }
  catch (error) { if (error instanceof Problem) throw error; throw new Problem("read", side); }
}

function runInWorker(request: Request, signal: AbortSignal) {
  return new Promise<Reply>((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([__WORKER_SCRIPT__], { type: "text/javascript" }));
    let worker: Worker;
    try { worker = new Worker(url); }
    catch (error) { URL.revokeObjectURL(url); reject(error); return; }
    const timer = setTimeout(() => done({ error: "timeout" }), LIMITS.timeoutMs);
    function done(reply: Reply) {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(reply);
    }
    signal.addEventListener("abort", () => done({ error: "internal" }), { once: true });
    worker.onmessage = e => done(e.data as Reply);
    worker.onerror = () => done({ error: "internal" });
    worker.postMessage(request);
  });
}

async function compare(example?: Request) {
  if (active) return;
  const { before, after } = files;
  const controller = new AbortController();
  active = controller;
  openModal(`<h2 id="dialog-title">${t("Checking dates…", "正在核对日期…")}</h2>
    <p>${t("Expanding recurring events in this tab.", "正在本地展开重复日程。")}</p>
    <button class="plain" data-action="dismiss">${t("Cancel", "取消")}</button>`);
  try {
    const request = example ?? {
      options,
      before: await read(before!, "before", controller.signal),
      after: await read(after!, "after", controller.signal),
    };
    if (controller.signal.aborted) return;
    const result = await runInWorker(request, controller.signal);
    if (controller.signal.aborted) return;
    if ("error" in result) throw new Problem(result.error, result.side);
    report = result.report;
    sample = example;
    dialog.close();
    draw();
    window.scrollTo(0, 0);
  } catch (error) {
    if (controller.signal.aborted) return;
    const problem = error instanceof Problem ? error : new Problem("internal");
    byId("problem").textContent = (problem.side ? word(lang, sideText[problem.side]) + " · " : "") + word(lang, problemText[problem.code]);
    byId("problem").scrollIntoView({ block: "center" });
  } finally {
    if (active === controller) { active = null; dialog.close(); }
  }
}

function download(name: string, data: string, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type: type + ";charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function exportModal() {
  openModal(`<h2 id="dialog-title">${t("Export report", "导出报告")}</h2>
    <p>${t("Both formats include every row, including unchanged meetings. Times are in UTC. Choose JSON to keep all warnings and settings.", "两种格式都包含全部记录，含未变化日程，时间采用 UTC。JSON 另含所有提示和设置。")}</p>
    <label class="redact"><input id="redact" type="checkbox">${t("Hide titles and locations", "隐藏标题和地点")}</label>
    <p class="footnote">${t("Dates and time zones remain visible. Review before sharing.", "日期和时区仍可见，分享前请核对。")}</p>
    <div class="actions"><button class="primary" data-action="json">${icon("download")} JSON</button>
    <button class="plain" data-action="csv">${icon("download")} CSV</button></div>`);
}

function downloadReport(format: "json" | "csv") {
  if (!report) return;
  const r = input("redact").checked ? withoutText(report) : report;
  const name = `ical-drift-${r.window.from}-${r.window.to}.${format}`;
  if (format === "json") download(name, JSON.stringify(r, null, 2) + "\n", "application/json");
  else download(name, "\uFEFF" + csv(r), "text/csv");
  dialog.close();
}

function cancel() { active?.abort(); active = null; dialog.close(); }
dialog.addEventListener("cancel", cancel);
dialog.addEventListener("click", e => { if (e.target === dialog) {
  const rect = dialog.getBoundingClientRect();
  if (e.clientX < rect.left || e.clientX > rect.right || e.clientY < rect.top || e.clientY > rect.bottom) cancel();
} });
window.addEventListener("dragover", e => e.preventDefault());
window.addEventListener("drop", e => e.preventDefault());
document.addEventListener("click", event => {
  const button = (event.target as Element).closest<HTMLButtonElement>("button[data-action]");
  switch (button?.dataset.action) {
    case "home": report = null; sample = undefined; draw(); window.scrollTo(0, 0); break;
    case "language": lang = lang === "zh" ? "en" : "zh"; draw(); break;
    case "help": openModal(help(lang)); break;
    case "licenses": openModal(`<h2 id="dialog-title">${t("Licenses", "许可协议")}</h2><pre>${esc(__LICENSES__)}</pre>`); break;
    case "demo": void compare(demo); break;
    case "all-day": void compare(allDayDemo); break;
    case "pick-before": input("file-before").click(); break;
    case "pick-after": input("file-after").click(); break;
    case "clear-before": delete files.before; home(); break;
    case "clear-after": delete files.after; home(); break;
    case "swap": files = { before: files.after, after: files.before }; home(); break;
    case "dismiss": cancel(); break;
    case "export": exportModal(); break;
    case "json": case "csv": downloadReport(button.dataset.action); break;
    case "samples":
      openModal(`<h2 id="dialog-title">${t("Sample files", "示例文件")}</h2>
        <p>${sample === allDayDemo
          ? t("Compare February 28 through March 1, 2028 in UTC. The first synthetic file deliberately ends a holiday on its start date.",
            "选择 UTC 时区，核对 2028 年 2 月 28 日至 3 月 1 日。第一份虚构文件刻意把全天假期的结束日期写成了开始日期。")
          : t("Compare these synthetic exports for March 2027 in America/New_York. The weekly review shifts after daylight saving begins on March 14.", "请选用 America/New_York 时区，对比 2027 年 3 月的两份虚构数据。3 月 14 日进入夏令时，之后的每周评审出现了时差。")}</p>
        <div class="actions">${sides.map(s => `<button class="plain" data-action="demo-${s}">${icon("download")} ${sampleName(s)}</button>`).join("")}</div>`); break;
    case "demo-before": case "demo-after": {
      const side = button?.dataset.action === "demo-before" ? "before" : "after";
      if (sample) download(sampleName(side), sample[side], "text/calendar");
      break;
    }
  }
});
draw();
if (location.hash === "#demo") void compare(demo);
else if (location.hash === "#all-day") void compare(allDayDemo);

function sampleName(side: Side) {
  return (sample === allDayDemo ? "all-day-" : "") + side + ".ics";
}
