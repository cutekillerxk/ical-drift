import { icon } from "./icons.ts";
import type { Lang } from "../words.ts";

export function escape(text: string): string {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

export function timeline(lang: Lang) {
  const zh = lang === "zh";
  return `<figure class="timeline" aria-label="${zh ? "示例，设计评审从 9 点推迟至 10 点" : "Example. Design review moved from 09:00 to 10:00."}">
    <figcaption><span>${icon("calendar", 16)} ${zh ? "3 月 15 日，周一" : "Monday, Mar 15"}</span>
      <span class="zone">${zh ? "纽约" : "New York"}</span></figcaption>
    <div class="tracks" aria-hidden="true">
      <div class="hour h1">08:00</div><div class="hour h2">09:00</div><div class="hour h3">10:00</div><div class="hour h4">11:00</div>
      <span class="track-name before">${zh ? "迁移前" : "Before"}</span><span class="track-name after">${zh ? "迁移后" : "After"}</span>
      <div class="appointment original"><strong>09:00</strong><span>${zh ? "设计评审" : "Design review"}</span></div>
      <div class="appointment changed"><strong>10:00</strong><span>${zh ? "设计评审" : "Design review"}</span></div>
      <div class="jump"><svg viewBox="0 0 76 44" preserveAspectRatio="none" width="76" height="44" fill="none"><path d="M2 2v14q0 17 17 17h51m-8-8 8 8-8 8" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        <b>${zh ? "+60 分钟" : "+60 min"}</b></div>
    </div></figure>`;
}

export function help(lang: Lang) {
  return lang === "zh" ? `
    <h2 id="dialog-title">如何核对日历</h2>
    <h3>准备两份导出</h3>
    <p>从原日历和迁移后的日历各导出一份 .ics 文件。如果下载的是 ZIP，请先解压并选出对应的日历。选择需要核对的日期和时区，只比对在此范围内开始的日程，含首尾两天。</p>
    <h3>逐次比较</h3>
    <p>按标识（UID）和原定时间对应重复日程。若同一系列的原定时间变化，仅在前后 12 小时内双方各有一个候选时尝试匹配。点开每行可查看依据。不同标识的候选始终单列，需要人工确认。</p>
    <p>比对开始时间、时长、全天设置、标题和地点。提醒、参与人、邀请状态及备注不参与比对。全天按日期计算。未指定时区的时间按所选时区解释。使用设备自带的 IANA 时区规则，忽略内嵌时区定义。</p>
    <p>不同浏览器或系统的时区数据版本可能不同。涉及近年调整过夏令时的地区，请先更新浏览器和系统，再与原日历核对时间。</p>
    <h3>已知边界</h3>
    <p>每份文件需为 UTF-8，最大 10 MiB、12,000 条 VEVENT、25,000 次日程。一次最长 732 天，运行 20 秒后停止。不支持的规则会在报告中标出，同一标识在另一份文件里的对应日程也会排除。</p>
    <p>应用不联网读取日历，也不会改动原文件。导出的报告仍可包含私人日程。提交问题时请使用虚构数据。</p>` : `
    <h2 id="dialog-title">How to compare calendars</h2>
    <h3>Start with two exports</h3>
    <p>Export an .ics file from each calendar. If your download is a ZIP, unpack it and pick the corresponding calendar on each side. Only meetings that start inside the selected dates count. Both days are included.</p>
    <h3>Compare actual meetings</h3>
    <p>Recurring meetings are paired by UID and original time slot. When a rule shifts the slots, a nearby pair must be the only match within 12 hours in both directions. Open any row to see the evidence. Different IDs always require review.</p>
    <p>We compare starts, duration, all-day status, title and location. Reminders, guests, attendance and notes are outside scope. All-day dates stay fixed. Times with no zone use your display zone. Device IANA rules take precedence over embedded time zone definitions.</p>
    <p>Time zone data varies across browsers and operating systems. Keep both up to date and double-check regions with recent clock changes against the original calendar.</p>
    <h3>Know the limits</h3>
    <p>Each UTF-8 file can contain up to 10 MiB, 12,000 VEVENT records and 25,000 occurrences. Check up to 732 days at once. Processing stops after 20 seconds. Unsupported events and their matching UIDs on the other side are excluded and flagged.</p>
    <p>Files stay on this device. Original calendars remain untouched. Reports can contain private details. Use synthetic data in public bug reports.</p>`;
}
