# When a holiday ends on its start date

[Try the leap-day example](https://cutekillerxk.github.io/ical-drift/#all-day) · [中文示例](https://cutekillerxk.github.io/ical-drift/?lang=zh#all-day) · [Report fields](report.md)

A subscriber [reported](https://github.com/lanceliao/china-holiday-calender/issues/44) that Outlook displayed midnight to midnight for holidays other clients showed as all-day events. The feed [changed the end dates](https://github.com/lanceliao/china-holiday-calender/commit/2f65c4a05e8bab081ce1b4d12c20543bea1917c5). We compared the public files on either side of that edit. We did not run Outlook.

## Read one record

The following [synthetic before](../examples/all-day-before.ics) and [after](../examples/all-day-after.ics) files contain an office closure and a short meeting. The first file has an invalid explicit end on the closure.

```ics
DTSTART;VALUE=DATE:20280229
DTEND;VALUE=DATE:20280229
```

An all-day event includes its start and stops **before** its end. The explicit end must be later than the start. If the closure lasts only February 29, its exclusive end is March 1. If the intended length is unknown, check the source before making any edit. A standalone all-day event without an end or duration already defaults to one day. See [RFC 5545 `3.6.1](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.6.1) and [`3.8.2.2](https://www.rfc-editor.org/rfc/rfc5545.html#section-3.8.2.2).

```sh
node build/ical-drift.mjs examples/all-day-before.ics examples/all-day-after.ics --zone UTC --from 2028-02-28 --to 2028-03-01 --redact --check
```

The command returns **3**. The meeting compares normally. The closure and its counterpart are excluded, with enough context to find the original records. iCal Drift never modifies the calendars. A preview of the next day's date does not decide the intended length.

## What the public files showed

All comparisons used `Asia/Shanghai`. Counts apply to the exact revisions below. These are public calendar data checks, with no need for account access or private exports.

| Scenario | Dates selected | Result |
| --- | --- | --- |
| Changed all-day ends in [the old feed](https://github.com/lanceliao/china-holiday-calender/blob/7b4d38dc5416e1d7b7942be6b8f1f1c7cc6c1c81/holidayCal.ics) and [the updated feed](https://github.com/lanceliao/china-holiday-calender/blob/2f65c4a05e8bab081ce1b4d12c20543bea1917c5/holidayCal.ics) | 2024 | Of 108 records per file, the old feed had 86 all-day entries with equal dates. The updated feed set each of those ends one day later. 28 started in 2024. All 28 counterpart dates and record numbers agreed with an independent parser. Eight other events within the window remained comparable and unchanged. Exit 3. |
| [Before](https://github.com/YangH9/ChinaCalendar/blob/345e88527cbee7dd781c9a8f8b95c470c7ed06b5/cal_holiday_1.ics) and [after](https://github.com/YangH9/ChinaCalendar/blob/0dfaa3cc6965e265b95bad7cecb7583559479cd9/cal_holiday_1.ics) an ID change | 2025–2026 | 24 events on each side, with disjoint UID sets but equal start, end, title and location values. Default mode suggested 24 pairs for review. `--strict-uid` reported 24 one-sided records each way. Exit 1 in both modes. |
| [Companion feed](https://github.com/YangH9/ChinaCalendar/blob/345e88527cbee7dd781c9a8f8b95c470c7ed06b5/cal_holiday.ics) at [the same two revisions](https://github.com/YangH9/ChinaCalendar/blob/0dfaa3cc6965e265b95bad7cecb7583559479cd9/cal_holiday.ics) | 2025–2026 | All 72 records retained their IDs and compared fields. Exit 0. |
| [Prior calendar](https://github.com/lanceliao/china-holiday-calender/blob/d498762870c0fe394aa56be9547026ff62d8d9c4/holidayCal.ics) and [new annual edition](https://github.com/lanceliao/china-holiday-calender/blob/dd00a8d026decd6bebf5f67b49184663722a0ecc/holidayCal.ics) | 2026, then 2026–2027 | All 39 starts in 2026 matched. Including 2027 found 34 additions. Exit 0 changed to 1. |

The date range filters occurrences. Exclusion counts cover whole UID groups in **both files**, including records outside the selected window. In the first row, 86 invalid records plus 86 excluded counterparts account for 172 skipped records. The subset in the date picker shows the reported invalid starts in the chosen range. Switch to **Both files** to inspect the remaining notices. The numbers do not mean 172 holidays went missing.

The Python check also reads [one earlier revision](https://github.com/lanceliao/china-holiday-calender/blob/209fbfe71a5bd3640cddacc8ad22899716f6693e/holidayCal.ics) to verify that an alarm edit left the compared date, title and location fields unchanged. iCal Drift does not compare alarms. Matching the supported fields cannot certify every property in a feed or predict how a specific client will display them.

## Repeat the independent check

The application and default tests have no need for these downloads. From a checkout, build the CLI, then opt into the Python check. The [script](../scripts/verify-holidays.py) fetches nine public ICS files pinned by commit and SHA-256 into temporary storage. It decodes individual VEVENT properties with Python's `icalendar` library, invokes the CLI on the same files, and checks the dates, positions, totals and exit codes. The reference assumes the non-recurring structure of these particular feeds.

```sh
npm ci --ignore-scripts
npm run build
uv run --with icalendar==7.3.3 --with tzdata==2026.2 --with python-dateutil==4.0.0 python scripts/verify-holidays.py --download
```

Tested with Python 3.15.1 and Node.js 24.16.0. For local replay use `--files DIRECTORY` in place of `--download` with files named after the source keys in the script, such as `7b4d38d.ics`. No public feed is bundled with the application.

## 中文复现要点

[打开闰日示例](https://cutekillerxk.github.io/ical-drift/?lang=zh#all-day)。若只放假 2 月 29 日一天，结束日期要写 3 月 1 日。两份示例中另有一次交接会没有变化。比对程序排除假期及对侧同标识记录，返回 3，原文件保持不变。

拿第一组公开日历实验举例，两侧各有 108 条事件。旧文件中 86 条全天事件的起止日期重合。新文件把这 86 条的结束日期各延后一天。选择 2024 年后能看到其中 28 条的对应日期，另有 8 条事件可以正常比较。切到“两份文件全部”可查看其余日期。文件级排除总数 172 包含另一侧对应的 86 条，不能据此判断丢失了多少假期。

另一组日历变更了 24 条事件的标识，开始、结束、标题、地点均相同。默认模式把它们列成 24 组待核对项，严格标识模式则会出现 24 条仅在旧文件、24 条仅在新文件的记录。不同来源中的相似事件仍需人工判断。
