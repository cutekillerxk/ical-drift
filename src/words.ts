import type { Field, Kind, NoticeCode, Pairing, ProblemCode, Side } from "./model.ts";

export type Lang = "en" | "zh";
type Words = [string, string];
export function word(lang: Lang, pair: Words): string { return pair[lang === "zh" ? 1 : 0]; }

export const sideText: Record<Side, Words> = {
  before: ["Before", "迁移前"],
  after: ["After", "迁移后"],
};

export const exceptionLocation: Words = [
  "This exception lists no location. Some calendar apps may use the series location.",
  "该次例外未注明地点。部分日历应用可能沿用系列地点。",
];

export const kindText: Record<Kind, Words> = {
  shifted: ["Moved", "时间变化"],
  edited: ["Edited", "内容变化"],
  missing: ["Before only", "仅迁移前有"],
  added: ["After only", "仅迁移后有"],
  review: ["Review IDs", "核对标识"],
  same: ["Unchanged", "未变化"],
};

export const fieldText: Record<Field, Words> = {
  start: ["Start", "开始时间"],
  duration: ["Duration", "时长"],
  title: ["Title", "标题"],
  location: ["Location", "地点"],
  allDay: ["All-day setting", "全天设置"],
};

export const pairText: Record<Pairing, Words> = {
  uid: ["Both events have the same UID.", "两份导出中的日程标识（UID）相同。"],
  slot: ["Same UID and original time slot, including any rescheduled date.", "标识（UID）和原定时间相同，可以追踪该次改期。"],
  start: ["Same UID and actual start time. The original slots differ.", "标识和实际开始时间相同，原定时间不同。"],
  nearby: ["Same UID. The only remaining starts within 12 hours of each other. Check this pairing.", "标识相同，剩余日程中前后 12 小时内只有这一对。请核对配对。"],
  content: ["Different UIDs. Only one pair shares this title, place and time. Confirm by hand.", "标识不同，仅这一对标题、地点和时间一致。请人工确认。"],
  similar: ["Different UIDs. Unique nearby starts within 12 hours share title, place and duration. Confirm by hand.", "标识不同，前后 12 小时内只有这一对标题、地点和时长相同。请人工确认。"],
  none: ["No unambiguous counterpart in this window. Check dates outside it too.", "此时间范围内没有明确的对应日程。也请核对范围外的日期。"],
};

export const noticeText: Record<NoticeCode, Words> = {
  "no-id": ["Missing or ambiguous UID.", "缺少标识（UID）或存在多个标识。"],
  duplicate: ["More than one master or exception for the same UID and slot.", "同一标识和原定时间有多个主日程或例外。"],
  detached: ["A recurrence exception has no master event.", "重复日程的例外缺少对应的主日程。"],
  "invalid-date": ["Missing, invalid or incompatible date values.", "日期缺失、无效或格式不兼容。"],
  "unknown-zone": ["Unknown time zone. No offset was assumed.", "时区无法识别，未推测偏移量。"],
  rule: ["Invalid or unsupported recurrence rule.", "重复规则无效或不受支持。"],
  range: ["Changes to an entire future series are unsupported.", "不支持一次性改动该次及之后所有日程。"],
  duration: ["Invalid duration or end time.", "时长或结束时间无效。"],
  "all-day-end": ["The all-day end date equals the start date. DTEND is exclusive.", "全天日程的结束日期与开始日期相同。DTEND 表示不包含在内的结束日期。"],
  "invalid-event": ["Malformed, repeated or oversized event field.", "日程字段格式有误、重复或过长。"],
  frequency: ["Minutely, secondly and sub-day all-day rules are unsupported.", "不支持按分钟或秒重复的日程，全天日程也不支持按小时重复。"],
  period: ["RDATE periods with their own end times are unsupported.", "不支持自带结束时间的 RDATE 时间段。"],
  floating: ["Times without a zone use the selected display zone.", "未指定时区的时间按所选显示时区处理。"],
  embedded: ["Device time zone rules take precedence over embedded VTIMEZONE definitions.", "使用设备的时区规则，忽略文件内嵌的 VTIMEZONE 定义。"],
  counterpart: ["The other export has a problem with this UID. Both sides were excluded.", "另一份文件中同一标识的日程有问题，两侧均已排除。"],
  empty: ["No VEVENT records found. Tasks and journals are outside the comparison.", "未找到 VEVENT 日程。任务和日志不参与比对。"],
  "calendar-scale": ["Only Gregorian calendars are supported.", "仅支持公历日历。"],
  exception: ["An exception conflicts with the original recurrence set or uses unsupported rules.", "例外与重复日程规则冲突，或使用了不支持的规则。"],
  "dst-edge": ["A clock change makes an explicit local time ambiguous or nonexistent. The pre-change offset was used.", "时钟切换导致本地时间重复或不存在，已使用切换前的偏移量。"],
  "gap-rule": ["The first local time falls in a clock gap. This recurrence pattern cannot be expanded reliably.", "首次开始时间落在调快时钟跳过的时段内，无法可靠展开这条重复规则。"],
  windows: ["Windows time zones use Unicode CLDR's global mappings. Regional rules can differ.", "Windows 时区按 Unicode CLDR 全球默认值映射，可能与本地规则不同。"],
};

export const problemText: Record<ProblemCode, Words> = {
  calendar: ["Choose one complete .ics calendar with matching BEGIN and END lines.", "请选择一份完整的 .ics 文件，检查 BEGIN 和 END 是否成对。"],
  dates: ["Choose valid dates in order, up to 732 days including both endpoints.", "请按先后顺序选择有效日期，含首尾两天最长 732 天。"],
  zone: ["Choose an IANA time zone such as Asia/Shanghai or UTC.", "请选择 IANA 时区，例如 Asia/Shanghai 或 UTC。"],
  bytes: ["Each file must fit in 10 MiB, with calendar fields up to 128 KiB.", "每份文件最多 10 MiB，日程字段上限 128 KiB。"],
  events: ["More than 12,000 VEVENT records. Export a smaller calendar.", "超过 12,000 条 VEVENT 记录，请按日历或日期拆分导出。"],
  occurrences: ["Too many dates or too much text after expansion. Narrow the comparison window.", "展开后的日程过多或文字总量太大，请缩小比对范围。"],
  encoding: ["Save the .ics file as UTF-8 and try again.", "请把 .ics 文件另存为 UTF-8 后重试。"],
  timeout: ["Stopped after 20 seconds. Try a smaller export or a shorter window.", "用时超过 20 秒，已停止。请缩小日期范围或导出较小的文件。"],
  internal: ["Could not finish the comparison. Check the file format or try a shorter window.", "无法完成比对，请检查文件格式或缩小日期范围。"],
  read: ["Could not read this file. Choose a local .ics file you can open.", "无法读取此文件。请选择可打开的本地 .ics 文件。"],
};
