# Verification

Fixtures are synthetic. No sample file was taken from an account or downloaded from an issue attachment.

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
