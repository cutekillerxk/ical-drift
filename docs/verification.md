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

## Independent recurrence expansion

[verify-zones.py](../scripts/verify-zones.py) uses Python dateutil and zoneinfo to expand 56 synthetic series. It compares those explicit UTC dates against the bundled CLI's expansion of the original time-zone-aware rules, using the full 2026–2027 window. The Python side ignores the host zoneinfo directory and loads the requested tzdata wheel.

The seven zones cover New York, Lord Howe, Kathmandu, Casablanca, Berlin, Chatham and UTC. The eight rules exercise intervals, last Fridays, a positional weekday, month ends, yearly dates and an inclusive UTC bound. The fixture contains no overrides. See [the separate exception tests](../test/expand.test.ts) for those.

First inspect the time zone database reported by Node.

```sh
node build/ical-drift.mjs --version
```

For Node 24.16.0 with IANA 2026b the matching Python wheel is `tzdata==2026.2`. With [uv](https://github.com/astral-sh/uv) installed, run the following.

```sh
uv run --with python-dateutil==2.9.0.post0 --with tzdata==2026.2 python scripts/verify-zones.py
```

| Node IANA data | Python IANA data | Observed result |
| --- | --- | --- |
| 2026b | 2026b | All 3,036 starts agreed. |
| 2026b | 2026f | 209 starts differed, all from Africa/Casablanca. |

The second row is a deliberate mismatch. Replace `tzdata==2026.2` with `tzdata==2026.6` to reproduce it on that Node runtime. Current runtimes can ship different data. Match versions before attributing an offset to recurrence logic. A newer database can reflect a real change in local clock policy.

These are targeted regression checks. They cover the fixtures described above and do not establish that every calendar client implements every rule the same way.
