# Verification

Bundled fixtures are synthetic. No sample file was taken from an account or downloaded from an issue attachment. A separate [opt-in check of public holiday feeds](holidays.md) uses nine pinned files from two open repositories.

## Automated checks

From a clean checkout with Node.js 22.18 or later, run the following.

```sh
npm ci --ignore-scripts
npm test
npm run build
node build/ical-drift.mjs --version
node build/ical-drift.mjs --demo
npm run test:browser
```

The [unit and command-line tests](../test) cover date windows, UTC midnight, DST gaps and folds, all-day dates, exceptions, repeated IDs, malformed inputs, partial reports, spreadsheet escaping and the exit codes. Both CLI and browser use [the same comparison function](../src/compare.ts).

The [browser test](../scripts/browser.mjs) uses installed Chrome, or the executable at `CHROME_PATH`, through Playwright Core. It opens a subpath on a temporary loopback server and a local HTML file with networking disabled. It checks two languages, desktop and mobile widths, file selection and swapping, strict ID behavior, filtering, downloadable sample files, JSON equality, redaction, malformed data and external requests. To reproduce the images in the project overview run `npm run test:browser -- --screenshots` and look in `artifacts/`.

## An exception with no room

The synthetic [before](../examples/location-before.ics) and [after](../examples/location-after.ics) files contain two weekly workshops in UTC. Both move the second session from 13:00 to 14:00. The only difference is the absence of `LOCATION:Room 2` on the second VEVENT in the after file.

```sh
node build/ical-drift.mjs examples/location-before.ics examples/location-after.ics --from 2026-03-17 --to 2026-03-17 --zone UTC --check
```

Expect exit 1, one edit to `location` and no time shift. The exception states no room. Some clients may still display the series location. Reversing the files reverses the location change. When both exceptions omit the room, changing the master's room only affects the first session. [Automated controls](../test/compare.test.ts) cover this case and an explicit empty location. [Field semantics](report.md#fields-on-a-recurrence-exception) explain the distinct defaults for title and duration.

Python [icalendar](https://github.com/PyCalendar/icalendar) 7.3.3 serialized the two files. An independent expansion with [recurring-ical-events](https://github.com/PyCalendar/recurring-ical-events) 3.10.3 and a separate call to [ical.js](https://github.com/kewisch/ical.js) 2.2.1 `Event.getOccurrenceDetails` each returned Room 2 before and no room after. To replay the Python check, save this snippet as `check_room.py` and run `uv run --with icalendar==7.3.3 --with recurring-ical-events==3.10.3 python check_room.py` from the repository root.

```python
from datetime import datetime, timezone
from pathlib import Path
from icalendar import Calendar
from recurring_ical_events import of

for side in ("before", "after"):
    raw = Path(f"examples/location-{side}.ics").read_bytes()
    start = datetime(2026, 3, 17, tzinfo=timezone.utc)
    [meeting] = of(Calendar.from_ical(raw)).between(start, start.replace(day=18))
    print(side, meeting.start, repr(str(meeting.get("location", ""))))
```

## When the first meeting falls in a clock gap

The synthetic [before](../examples/gap-before.ics) and [after](../examples/gap-after.ics) files differ by one digit. Select both in the app, use `America/New_York` and compare March 8–15, 2026. From a checkout you can also run this after building.

```sh
node build/ical-drift.mjs examples/gap-before.ics examples/gap-after.ics --from 2026-03-08 --to 2026-03-15 --zone America/New_York --show-same --check
```

| Local date | Before | After | Expected |
| --- | --- | --- | --- |
| March 8 | 03:30 (07:30 UTC) | 03:30 (07:30 UTC) | Same |
| March 15 | 02:30 (06:30 UTC) | 03:30 (07:30 UTC) | Moved +60 min |

The command exits 1. Narrow the window to March 15 alone and the shift still appears.

New York skips 02:30 on March 8. [RFC 5545 §3.3.5](https://datatracker.ietf.org/doc/html/rfc5545#section-3.3.5) interprets an explicit local time in that gap with the previous offset. [Section 3.3.10](https://datatracker.ietf.org/doc/html/rfc5545#section-3.3.10) counts this first `DTSTART` and supplies missing clock fields for the remaining occurrences from the original value. A later generated time that falls in a gap is skipped without consuming `COUNT`.

For a gap at the first start, the engine supports one local clock time per date with daily, weekly, monthly and yearly rules. Hourly rules, multiple clock values, `BYSETPOS` or a clock jump across a date boundary can also change which dates are selected. Those groups receive a `gap-rule` exclusion and CLI exit 3. A single event in a gap and a start during a fall-back fold still use the pre-transition offset.

## Independent recurrence expansion

[verify-zones.py](../scripts/verify-zones.py) uses Python dateutil and zoneinfo to expand two sets of synthetic series. It compares those explicit UTC dates against the bundled CLI's expansion of the original time-zone-aware rules, using the full 2026–2027 window. The Python side ignores the host zoneinfo directory and loads the requested tzdata wheel.

The first set covers New York, Lord Howe, Kathmandu, Casablanca, Berlin, Chatham and UTC. The eight rules exercise intervals, last Fridays, a positional weekday, month ends, yearly dates and an inclusive UTC bound. The second set starts in clock gaps across New York, Santiago, Berlin, Lord Howe, Chatham, Casablanca and Beirut. All 679 starts from those 98 series agreed with IANA 2026b on both sides. The fixtures contain no overrides. See [the separate exception tests](../test/expand.test.ts) for those.

First inspect the time zone database reported by Node.

```sh
node build/ical-drift.mjs --version
```

For Node 24.16.0 with IANA 2026b the matching Python wheel is `tzdata==2026.2`. With [uv](https://github.com/astral-sh/uv) installed, run the following.

```sh
uv run --with python-dateutil==2.9.0.post0 --with tzdata==2026.2 python scripts/verify-zones.py
```

| Node IANA data | Python IANA data | First set of 56 series |
| --- | --- | --- |
| 2026b | 2026b | All 3,036 starts agreed. |
| 2026b | 2026f | 209 starts differed, all from Africa/Casablanca. |

The second row is a deliberate mismatch. Replace `tzdata==2026.2` with `tzdata==2026.6` to reproduce it on that Node runtime. Current runtimes can ship different data. Match versions before attributing an offset to recurrence logic. A newer database can reflect a real change in local clock policy.

These are targeted regression checks. They cover the fixtures described above and do not establish that every calendar client implements every rule the same way.
