# iCal Drift

**Compare the meetings that actually occur in two .ics calendars.** Check a migration, a restored backup or an updated timetable without connecting either account.

[Open iCal Drift](https://cutekillerxk.github.io/ical-drift/) · [Explore the example](https://cutekillerxk.github.io/ical-drift/#demo) · [中文说明](README.zh-CN.md) · [Releases](https://github.com/cutekillerxk/ical-drift/releases) · [Command line](#command-line)

The [before](examples/before.ics) and [after](examples/after.ics) exports each contain **eight meetings in March 2027**. [Compare three Mondays in New York](https://cutekillerxk.github.io/replay-notes/?lang=en#calendar/8). One weekly review moved from 09:00 to 10:00 after the daylight saving change. A skipped week came back, and a research meeting disappeared.

![The example report shows two moved meetings, a room change, two one-sided dates and a possible ID change](docs/report.png)

## Try it in a minute

1. Open the [web app](https://cutekillerxk.github.io/ical-drift/) and choose **Try an example**. Open the March 15 row to compare the two UTC instants and the original time zones.
2. For your own data, export the corresponding calendar from each app as UTF-8 `.ics`. If an export came as a ZIP, unpack it first.
3. Select a date range and display zone. Both endpoint dates are included. The filter uses the **start** of each occurrence. Pick dates around a clock change if that is where the problem appears.
4. Review the differences. Check any excluded records before trusting a clean result. Download JSON for a complete report or CSV for a spreadsheet.

**Offline use** · Choose **Save offline copy** on the website and open the downloaded HTML file. The comparison runs in a browser worker. There is no account, server-side processing, analytics, remote calendar access or persistent browser storage. The page's content security policy blocks network connections from scripts. Original calendars are read-only.

Reports can still expose private information. **Hide titles and locations** removes those fields and details from notices. Dates, time zones and record numbers remain visible.

### Why was a holiday excluded?

[Check a leap-day closure](https://cutekillerxk.github.io/ical-drift/#all-day). The start and end both say February 29. If it lasts one day, the exclusive end should be March 1. Find the event number, see the corresponding dates in the other file, and check the intended duration before editing anything.

In two [public calendar revisions](docs/holidays.md), 86 entries had this issue. Choosing 2024 narrowed the list to 28 affected starts. A different feed changed 24 IDs without changing the event details. Compare the suggested pairs with `--strict-uid` to see how a rewritten ID can look like a lost meeting.

## Command line

Use the standalone `ical-drift.mjs` build with Node.js 22.18 or later. It bundles its runtime dependencies. A source checkout can produce the same file with `npm ci && npm run build`.

```sh
node build/ical-drift.mjs --demo
node build/ical-drift.mjs examples/before.ics examples/after.ics --from 2027-03-01 --to 2027-03-31 --zone America/New_York
node build/ical-drift.mjs old.ics new.ics --from 2027-01-01 --to 2027-12-31 --zone Europe/Berlin --format json --redact > report.json
```

If you downloaded the standalone file, replace `build/ical-drift.mjs` with its local path. In a checkout you can also run `npm run compare -- --demo`.

| Option | What changes |
| --- | --- |
| `--from`, `--to` | Inclusive dates in `YYYY-MM-DD` format. The normal default is today through the next 89 days. |
| `--zone` | IANA time zone for display, day boundaries and floating times. Defaults to the system zone. |
| `--strict-uid` | Turn off cross-ID suggestions. |
| `--format text\|json\|csv` | Text shows differences. JSON and CSV include every row. JSON also includes settings and notices. |
| `--show-same` | Include unchanged rows in the text report. |
| `--redact` | Omit titles, locations and free-text notice details. |
| `--check` | Return exit code 1 if any differences or ID suggestions remain. |
| `--lang zh` | Chinese headings and diagnostics. |
| `--version` | Show the iCal Drift, Node, ICU and time zone data versions. |

Exit code **0** means comparison completed. **1** means `--check` found differences. **2** means bad input, a resource limit or a process failure. **3** means records were excluded and the report is incomplete. Code 3 takes precedence over code 1.

**Reading an empty CSV** · If exclusions leave no comparable occurrences, the CSV contains one `kind=summary` row with both skipped counts. A complete comparison with zero occurrences produces only the header. Use JSON for the reasons behind each exclusion.

## How to read a match

- **Same UID** · A single event is paired by UID. Recurring occurrences are paired by their original slot, including a moved `RECURRENCE-ID`, then by actual start. If a rule shifted, two timed starts may also pair when each is the other's only remaining candidate within 12 hours. These rows say `nearby` in the report.
- **Changed UID** · A unique visible match with the same title, place and time is a suggestion. So is an otherwise identical meeting of the same duration within 12 hours when the pairing is unambiguous. These always go to **Review IDs**. Empty titles are never used to suggest matches.
- **Before only / After only** · An occurrence has no clear counterpart inside the chosen window. It may have moved outside that range. Check both calendars before making changes.
- **Similar copies** · Two records share a title, location, start and end in one export. Distinct meetings can look identical.

The comparison covers start, duration, all-day setting, title and location. A changed reminder, attendee, invitation status, description or attachment does not appear. Cancellations remove occurrences from the visible set. Timed shifts use elapsed time. All-day shifts use calendar days, with an exclusive end date in exports.

**One meeting changes rooms.** A rescheduled occurrence can carry its own location. If its exception record omits the room, the report shows “Unspecified” even if the series has a room. Your calendar app may still display the series location. A missing title or duration continues to use the series value. [Try the two-date example](docs/verification.md#an-exception-with-no-room)

See [report fields and pairing rules](docs/report.md) for exact behavior.

## What can go wrong

People have described [manually comparing imported events side by side](https://www.reddit.com/r/ProtonMail/comments/1hk2pme/), [a skipped recurrence blocking a calendar import](https://github.com/nextcloud/calendar/issues/6323) and [weekly events moving a day when UTC crosses midnight](https://github.com/ivan-lednev/obsidian-day-planner/issues/820). The tests include synthetic versions of these patterns. iCal Drift compares what the files encode. A calendar app can display a correct file incorrectly.

- Recurrence expansion uses [rrule-temporal](https://github.com/ggaabe/rrule-temporal) with [ical.js](https://github.com/kewisch/ical.js) property parsing and [Temporal](https://github.com/fullcalendar/temporal-polyfill). The engine handles hourly through yearly rules, point-valued `RDATE`, `EXDATE`, individual overrides and cancellations.
- Time zones use the runtime IANA database. Embedded `VTIMEZONE` rules are ignored, and exact Windows zone names map through [Unicode CLDR](https://github.com/unicode-org/cldr) global defaults. These assumptions are flagged. Unknown zones exclude the affected UID on both sides. Times with no zone use the selected display zone.
- If the first start falls in a clock gap, a weekly meeting written as 02:30 may start at 03:30 just once. Later dates retain 02:30. In this case the tool excludes hourly rules, multiple times per day, `BYSETPOS` and jumps into another date. [Reproduce the one-hour shift](docs/verification.md#when-the-first-meeting-falls-in-a-clock-gap)
- Unsupported cases include custom zones, non-Gregorian calendars, conflicting masters, orphan exceptions, `RANGE=THISANDFUTURE`, `EXRULE`, `RDATE` periods and minutely or secondly rules. Unsupported groups are excluded with a notice.
- One UTF-8 `VCALENDAR` per file. The working limits are 10 MiB, 12,000 VEVENT records and 25,000 expanded starts per side, up to 732 days per run. Large fields, dense recurrence rules and expanded text have additional limits. A worker times out after 20 seconds.

**The time zone database matters.** In the [independent Python check](scripts/verify-zones.py), 3,036 generated starts across seven zones and eight rule patterns agreed with Node 24.16.0 when both used IANA 2026b. Changing only Python to IANA 2026f produced 209 differences, all in Casablanca. Check `--version` and align time zone data when investigating a discrepancy. [Reproduction notes](docs/verification.md)

## Development

```sh
npm ci --ignore-scripts
npm test
npm run build
npm run preview
npm run test:browser
```

The build produces a self-contained `dist/index.html` and `build/ical-drift.mjs`. Browser checks use an installed Chrome through Playwright Core. Set `CHROME_PATH` to use a different Chromium executable. No calendar fixtures come from real accounts.

Found a mismatch? [Open an issue](https://github.com/cutekillerxk/ical-drift/issues/new) with two **synthetic** events, expected times, display zone, selected dates and browser or CLI version. Please leave personal exports and unredacted reports out of public issues.

## Project notes

AI assistance through OpenAI Codex was used for research, implementation, interface design, documentation, test generation and local verification. The [test suite](test), [sample exports](examples) and [independent recurrence check](scripts/verify-zones.py) are available for inspection.

Original code is licensed under [MIT](LICENSE). Bundled components retain their own [licenses and source links](THIRD_PARTY_NOTICES.txt).
