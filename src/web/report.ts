import type { Instance, Kind, Report, Row, Side } from "../model.ts";
import { KINDS } from "../model.ts";
import { delta, noticeLabel, when } from "../format.ts";
import type { Lang } from "../words.ts";
import { exceptionLocation, fieldText, kindText, pairText, sideText, word } from "../words.ts";
import { icon } from "./icons.ts";
import { escape as esc } from "./markup.ts";

type Filter = "changes" | "duplicates" | Kind;
const pageSize = 40;
const kindIcon = {
  shifted: "clock", edited: "edit", missing: "minus", added: "plus", same: "check", review: "search",
} as const;

function dateLabel(date: string, lang: Lang) {
  const [year, month, day] = date.split("-").map(Number);
  if (!year || !day) return date;
  if (lang === "zh") return `${month} 月 ${day} 日`;
  return ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][month - 1] + " " + day;
}

function moment(item: Instance | null, zone: string, lang: Lang, years: boolean, side: Side) {
  const label = `<span class="sr">${word(lang, sideText[side])}</span>`;
  if (!item) return `<span class="moment absent">${label}—</span>`;
  const { date, time } = when(item, zone, lang);
  const compactDate = years ? date : date.split(" – ").map(d => dateLabel(d, lang)).join(" – ");
  return `<span class="moment">${label}<span>${esc(compactDate)}</span><strong>${esc(time)}</strong></span>`;
}

function evidence(item: Instance | null, side: Side, lang: Lang) {
  if (!item) return "<div></div>";
  const zh = lang === "zh";
  const name = esc(item.title || (zh ? "无标题" : "Untitled"));
  const zone = item.zone === "floating" ? (zh ? "浮动时间" : "Floating") : item.zone;
  const room = item.locationUnspecified ? word(lang, exceptionLocation) : item.location;
  const location = room ? `<span>${icon("pin", 14)} <bdi>${esc(room)}</bdi></span>` : "";
  return `<div class="evidence">
    <strong>${word(lang, sideText[side])} · VEVENT #${item.event}</strong>
    <bdi>${name}</bdi> ${location}
    <span class="mono">${esc(item.start)} → ${esc(item.end)}</span>
    <span>${zone ? (zh ? "源时区" : "Source zone") + " · " + esc(zone) :
      (zh ? "全天日程，结束日期不含当天" : "All-day end date is exclusive")}</span>
    ${item.original ? `<span>${zh ? "原定时间" : "Original slot"} · ${esc(item.original)}</span>` : ""}
  </div>`;
}

function rowView(row: Row, report: Report, lang: Lang) {
  const zh = lang === "zh";
  const { before: a, after: b, kind } = row;
  const item = (a ?? b)!;
  const zone = report.window.zone;
  const title = esc(item.title || (zh ? "无标题" : "Untitled"));
  const years = report.window.from.slice(0, 4) !== report.window.to.slice(0, 4);
  const shift = delta(row, lang);
  const desc = row.fields.map(field => word(lang, fieldText[field])).join(" · ");
  let subtitle = item.original ? `${icon("repeat", 13)} ${zh ? "重复日程" : "Recurring"}` : "";
  if (a && b && a.title !== b.title) subtitle = `→ <bdi>${esc(b.title || (zh ? "无标题" : "Untitled"))}</bdi>`;
  else if (a && b && a.location !== b.location) {
    const label = (i: Instance) => esc(i.location || (zh ? "未注明" : "Unspecified"));
    subtitle = `<bdi>${label(a)}</bdi> → <bdi>${label(b)}</bdi>`;
  } else if (kind === "edited" && !subtitle) subtitle = desc;
  const duplicate = row.duplicate && (row.duplicate === "both"
    ? (zh ? "两边均有相同记录" : "Similar copies on both sides")
    : (zh ? "相同记录" : "Similar copies") + " · " + word(lang, sideText[row.duplicate]));
  return `<details class="meeting ${kind}">
    <summary>
      <span class="kind">${icon(kindIcon[kind], 16)} ${word(lang, kindText[kind])}</span>
      <span class="title"><strong><bdi>${title}</bdi></strong><span>${subtitle}</span>
        ${duplicate ? `<span class="duplicate">${duplicate}</span>` : ""}</span>
      ${moment(a, zone, lang, years, "before")}<span class="transition">${icon("arrow", 16)}</span>
      ${moment(b, zone, lang, years, "after")}
      <span class="delta">${shift ? `<b>${shift}</b>` : ""}</span>
      <span class="toggle">${icon("down", 16)}</span>
    </summary>
    <div class="details">
      <p>${word(lang, pairText[row.pairing])} ${desc ? `<b>${zh ? "变动" : "Changed"} · ${desc}</b>` : ""}</p>
      <div class="evidence-grid">${evidence(a, "before", lang)}${evidence(b, "after", lang)}</div>
    </div>
  </details>`;
}

function dayDiagnostics(host: HTMLElement, report: Report, lang: Lang) {
  const all = report.notices.filter(n => n.allDayEnd);
  if (!all.length) return;
  const zh = lang === "zh";
  const inWindow = (date: string) => date >= report.window.from && date <= report.window.to;
  const visible = all.filter(n => inWindow(n.allDayEnd!.date));
  let subset = visible.length ? visible : all;
  let index = 0;
  const multiple = all.length > 1;
  host.className = "day-problem";
  host.setAttribute("aria-labelledby", "day-title");
  host.innerHTML = `<h2 id="day-title">${zh ? "全天日程的起止日期相同" : "An all-day event ends on its start date"}</h2>
    <p>${zh ? "结束日期不计入日程。若只占一天，DTEND 应写次日。原文件未改动，同一标识的相关日程均已排除。" :
      "The end date is exclusive. For a one-day event, DTEND should be the next date. Events with the same UID are excluded. Your files are unchanged."}</p>
    ${multiple ? `<div class="day-controls">
      <label>${zh ? "查看" : "Show"}
        <select id="day-scope">
          <option value="window" ${!visible.length ? "disabled" : ""}>${zh ? "起始日在范围内" : "Starts in window"} (${visible.length})</option>
          <option value="all" ${!visible.length ? "selected" : ""}>${zh ? "两份文件全部" : "Both files"} (${all.length})</option>
        </select>
      </label>
      <div>
        <button id="day-prev" aria-label="${zh ? "上一条全天提示" : "Previous all-day notice"}">${icon("back", 17)}</button>
        <span id="day-index"></span>
        <button id="day-next" aria-label="${zh ? "下一条全天提示" : "Next all-day notice"}">${icon("arrow", 17)}</button>
      </div>
    </div>` : ""}
    <div class="day-detail" aria-live="polite" aria-atomic="true"></div>`;

  const box = host.querySelector<HTMLElement>(".day-detail")!;
  const field = (label: string, value: string) =>
    `<div><dt>${esc(label)}</dt><dd>${esc(value)}</dd></div>`;
  function update() {
    const n = subset[index];
    const d = n.allDayEnd!, other = d.other;
    const side = word(lang, sideText[n.side]);
    const opposite = word(lang, sideText[n.side === "before" ? "after" : "before"]);
    const outside = !inWindow(d.date);
    box.innerHTML = `<dl>
      ${field(`${side} #${n.event} · DTSTART = DTEND`, d.date)}
      ${d.oneDayEnd ? field(zh ? "若只占一天，DTEND 应为" : "DTEND for one day", d.oneDayEnd) : ""}
      ${other ? field(`${opposite} #${other.event} · ${zh ? "同一标识" : "Same UID"}`, `${other.start} → ${other.end}`) : ""}
    </dl>
    <p class="day-count">${n.title ? `<bdi>${esc(n.title)}</bdi> · ` : ""}
      ${outside ? (zh ? "这条记录的开始日期在所选范围外。" : "This record starts outside the selected window.") :
        (zh ? "可在原文件中按 VEVENT 序号定位。" : "Use the VEVENT number to find the entry in your file.")}
      ${zh ? "完整提示见 JSON。" : "Export JSON for all notices."}</p>`;
    if (!multiple) return;
    host.querySelector("#day-index")!.textContent = `${index + 1} / ${subset.length}`;
    host.querySelector<HTMLButtonElement>("#day-prev")!.disabled = index === 0;
    host.querySelector<HTMLButtonElement>("#day-next")!.disabled = index + 1 === subset.length;
  }
  if (multiple) {
    const scope = host.querySelector<HTMLSelectElement>("#day-scope")!;
    scope.onchange = () => { subset = scope.value === "window" && visible.length ? visible : all; index = 0; update(); };
    host.querySelector<HTMLButtonElement>("#day-prev")!.onclick = () => { if (index > 0) { index--; update(); } };
    host.querySelector<HTMLButtonElement>("#day-next")!.onclick = () => { if (index + 1 < subset.length) { index++; update(); } };
  }
  update();
}

function notices(report: Report, lang: Lang) {
  if (!report.notices.length) return "";
  const zh = lang === "zh";
  const count = report.before.skipped + report.after.skipped;
  const title = count
    ? (zh ? `比对不完整，已排除 ${count} 条 VEVENT` : `Partial comparison · ${count} VEVENT records excluded`)
    : (zh ? "核对时区和文件范围" : "Time zone and file notes");
  const list = report.notices.slice(0, 30).map(n => `<li><bdi>${esc(noticeLabel(n, lang))}</bdi></li>`).join("");
  return `<details class="notices ${count ? "partial" : ""}">
    <summary>${icon(count ? "alert" : "info")} ${title} ${icon("down", 16)}</summary>
    <ul>${list}</ul>${report.notices.length > 30 ? `<p>${zh ? "完整提示请下载 JSON 报告。" : "Download JSON for the full list."}</p>` : ""}
  </details>`;
}

export function renderReport(host: HTMLElement, r: Report, lang: Lang, sample: boolean) {
  const zh = lang === "zh";
  const changes = r.rows.length - r.totals.same;
  const duplicates = r.rows.filter(row => row.duplicate).length;
  const filters: Filter[] = ["changes", ...KINDS];
  if (duplicates) filters.push("duplicates");
  let filter: Filter = changes ? "changes" : duplicates ? "duplicates" : "same";
  let page = 0;
  const counts = { ...r.totals, changes, duplicates };
  const label = (key: Filter) => key === "changes" ? (zh ? "所有差异" : "Differences")
    : key === "duplicates" ? (zh ? "疑似重复" : "Similar copies") : word(lang, kindText[key]);
  const incomplete = r.before.skipped + r.after.skipped > 0;
  const title = !r.rows.length ? (zh ? "所选范围内没有可比日程" : "No comparable starts in this window")
    : changes ? (zh ? `有 ${changes} 处需要核对` : `${changes} ${changes === 1 ? "item" : "items"} to check`)
    : incomplete ? (zh ? "请先核对被排除的日程" : "Review the excluded events")
    : (zh ? "可比的日程均一致" : "All compared meetings agree");
  const startCounts = zh
    ? `迁移前 ${r.before.occurrences} 次 · 迁移后 ${r.after.occurrences} 次`
    : `${r.before.occurrences} ${r.before.occurrences === 1 ? "start" : "starts"} before · ${r.after.occurrences} after`;

  host.innerHTML = `<div class="report">
    <div class="report-nav">
      <button data-action="home" class="text-link">${icon("back", 17)} ${zh ? "返回文件" : "Back to files"}</button>
      ${sample ? `<span class="sample">${zh ? "示例" : "Example"}</span>` : ""}
      <span class="range-label">${esc(r.window.from)} — ${esc(r.window.to)} · ${esc(r.window.zone)}</span>
    </div>
    <section class="report-head">
      <div><h1 id="report-heading" tabindex="-1">${title}</h1>
        <p>${startCounts} · ${zh ? `${r.totals.same} 次未变化` : `${r.totals.same} unchanged`}</p></div>
      <div class="actions">
        ${sample ? `<button class="plain" data-action="samples">${icon("file", 16)} ${zh ? "示例文件" : "Sample files"}</button>` : ""}
        <button class="primary" data-action="export">${icon("download", 17)} ${zh ? "导出报告" : "Export report"}</button>
      </div>
    </section>
    <section id="day-diagnostics"></section>
    ${notices(r, lang)}
    <section class="results">
      <div class="toolbar">
        <div class="filters" role="group" aria-label="${zh ? "按差异类型筛选" : "Filter by change"}">
          ${filters.map(key => `<button data-filter="${key}">${label(key)} <span>${counts[key]}</span></button>`).join("")}
        </div>
        <label class="search">${icon("search", 16)}<input type="search" id="query" autocomplete="off" placeholder="${zh ? "搜索日程或地点" : "Find an event"}" aria-label="${zh ? "搜索标题或地点" : "Search title or location"}"></label>
      </div>
      <div class="columns" aria-hidden="true">
        <span>${zh ? "变动" : "Change"}</span><span>${zh ? "日程" : "Meeting"}</span>
        <span>${word(lang, sideText.before)}</span><span></span><span>${word(lang, sideText.after)}</span>
        <span>${zh ? "时差" : "Shift"}</span><span></span>
      </div>
      <div id="rows"></div>
      <div id="pagination"></div>
      <div id="found" class="sr" aria-live="polite"></div>
    </section>
    <p class="report-note">${icon("info", 16)} ${zh ? "点开任一行查看配对依据。单侧出现的日程可能已移到所选日期范围外。时差按实际经过时间计算。" : "Open a row to check the pairing. One-sided meetings may have moved beyond the selected dates. Shifts show elapsed time."}</p>
    </div>`;

  dayDiagnostics(host.querySelector<HTMLElement>("#day-diagnostics")!, r, lang);
  const query = host.querySelector<HTMLInputElement>("#query")!;
  const buttons = host.querySelectorAll<HTMLButtonElement>("[data-filter]");
  const allRows = host.querySelector<HTMLElement>("#rows")!;
  const pagination = host.querySelector<HTMLElement>("#pagination")!;

  function update() {
    for (const button of buttons) button.setAttribute("aria-pressed", String(button.dataset.filter === filter));
    const q = query.value.trim().toLowerCase();
    const rows = r.rows.filter(row => {
      const match = filter === "changes" ? row.kind !== "same" : filter === "duplicates" ? row.duplicate : row.kind === filter;
      if (!match) return false;
      return !q || [row.before, row.after].some(item => item &&
        (item.title.toLowerCase().includes(q) || item.location.toLowerCase().includes(q)));
    });
    const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
    const noRows = !r.rows.length
      ? (zh ? "检查文件和排除提示，或返回并尝试其他日期。" : "Check the exports and exclusions, or go back and try different dates.")
      : (zh ? "没有符合当前筛选条件的日程。" : "No meetings match these filters.");
    allRows.innerHTML = visible.length ? visible.map(row => rowView(row, r, lang)).join("")
      : `<p class="no-rows">${noRows}</p>`;
    host.querySelector("#found")!.textContent = zh ? `筛选后 ${rows.length} 条` : `${rows.length} rows found`;
    const pages = Math.ceil(rows.length / pageSize);
    pagination.innerHTML = pages < 2 ? "" : `<nav>
      <button class="plain" id="prev" ${page ? "" : "disabled"}>${zh ? "上一页" : "Previous"}</button>
      <span>${page + 1} / ${pages}</span>
      <button class="plain" id="next" ${page + 1 < pages ? "" : "disabled"}>${zh ? "下一页" : "Next"}</button>
    </nav>`;
    const flip = (step: number) => {
      page += step;
      update();
      query.focus({ preventScroll: true });
      query.scrollIntoView({ block: "center" });
    };
    pagination.querySelector("#prev")?.addEventListener("click", () => flip(-1));
    pagination.querySelector("#next")?.addEventListener("click", () => flip(1));
  }

  for (const button of buttons) button.addEventListener("click", () => {
    filter = button.dataset.filter as Filter;
    page = 0;
    update();
  });
  query.addEventListener("input", () => { page = 0; update(); });
  update();
  host.querySelector<HTMLElement>("#report-heading")!.focus({ preventScroll: true });
}
