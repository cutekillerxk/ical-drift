# Reading and automating a comparison

The [TypeScript interfaces](../src/model.ts) define schema version 1. JSON is the authoritative format for diagnostics. CSV contains one line per comparison row plus the two counts of excluded VEVENT records. The CLI writes data to stdout and execution errors to stderr.

Since 0.2.0, a CSV with exclusions and zero comparable occurrences contains one sentinel row. Its `kind` is `summary`, its two `skipped_events_*` columns carry the counts and all other cells are empty. Exclude this row from meeting counts. A complete empty comparison still contains just the header. The JSON report has no sentinel rows.

## A report

| JSON field | Meaning |
| --- | --- |
| `schema` | Currently `1`. |
| `window` | The inclusive `from` and `to` start dates, IANA `zone` and boolean `suggest`. |
| `before`, `after` | `events` counts VEVENT records, `skipped` counts excluded records, `occurrences` counts eligible starts after expansion. A recurring event can yield many starts. |
| `totals` | Row counts for `same`, `shifted`, `edited`, `missing`, `added` and `review`. |
| `rows` | Every matched or unmatched occurrence. Rows are sorted by the before start when present, otherwise by the after start. |
| `notices` | Affected `side`, machine-readable `code`, excluded VEVENT count `skipped`, and optionally the event index, title and a diagnostic detail. |

Adding up the counts in `totals` gives the number of rows. The number of rows with a populated `before` equals `before.occurrences`, and likewise for `after`. One review suggestion accounts for one start on each side.

## Equal all-day start and end dates

Since 0.3.0 an explicit all-day `DTEND` equal to `DTSTART` generates a notice with `code: "all-day-end"`. Use `event` for the offending VEVENT number, including when the error is in an exception. The whole group stays excluded on both sides and the CLI returns 3. A missing end, conflicting duration, reversed interval or timed event does not produce this diagnostic.

The optional `allDayEnd` field holds the equal `date` and a conditional `oneDayEnd`, the following date if representable as a four-digit year. It also includes `other: {event, start, end}` when both groups are standalone events sharing one UID and the other side has exactly one valid all-day start in the selected window. The counterpart's end is the computed exclusive end and may be several days later. There is no pairing by title or across recurring groups for this check.

Dates and record numbers survive `--redact`. CSV retains exclusion totals, while JSON keeps the individual details. The UI can page through these warnings and filter the offending start dates without changing the report. [Try it with a public holiday feed](holidays.md).

## A row

```json
{
  "kind": "shifted",
  "pairing": "nearby",
  "fields": ["start"],
  "deltaSeconds": 3600,
  "before": {
    "event": 1,
    "series": 1,
    "title": "Design review",
    "location": "",
    "start": "2027-03-15T13:00:00Z",
    "end": "2027-03-15T14:30:00Z",
    "zone": "America/New_York",
    "allDay": false,
    "original": "2027-03-15T13:00:00Z"
  },
  "after": {
    "event": 1,
    "series": 1,
    "title": "Design review",
    "location": "",
    "start": "2027-03-15T14:00:00Z",
    "end": "2027-03-15T15:30:00Z",
    "zone": "UTC",
    "allDay": false,
    "original": "2027-03-15T14:00:00Z"
  }
}
```

The `event` and `series` numbers count VEVENTs from 1 in each original file. For moved instances `event` points to the override and `series` points to the master. `original` holds the slot before the override. UIDs, descriptions and attendees never appear in the report.

Timed starts and ends use UTC. The `zone` gives the original IANA zone or `floating` when the display zone supplied the missing context. Windows names use the CLDR global mapping. All-day records have `zone: null` and plain dates with exclusive ends. Shifts are signed differences of after minus before. A timed move uses `deltaSeconds`, an all-day move uses `deltaDays`. Changing between the two types does not produce a numeric delta.

A row with `kind: "missing"` has `after: null`. A row with `kind: "added"` has `before: null`. These labels are scoped to the selected start dates. If a meeting crossed the boundary, try a wider window.

`fields` lists any changes to `start`, `duration`, `title`, `location` and `allDay`. A move accompanied by a title change is counted once, as `shifted`. Suggested pairings across UIDs always get `review` even when the visible fields agree. An optional `duplicate` value of `before`, `after` or `both` flags repeated visible content in a file. Identical-looking meetings can be intentional.

## Fields on a recurrence exception

Each ordinary occurrence gets its location from the master VEVENT. A separate VEVENT with `RECURRENCE-ID` supplies its own `LOCATION`. An absent or empty value means the exception specifies no location. Some calendar clients may display the series room anyway. Check with the organizer before assuming a booking changed.

This comparison uses the component's own venue as described in [RFC 5545 §3.8.1.7](https://datatracker.ietf.org/doc/html/rfc5545#section-3.8.1.7) and the original slot from [§3.8.4.4](https://datatracker.ietf.org/doc/html/rfc5545#section-3.8.4.4). The choice to compare the stated room is a reporting convention. Calendar apps may handle sparse exceptions differently.

- If the master has a location and the exception has none, its JSON instance carries `location: ""` and the optional flag `locationUnspecified: true`. CSV leaves the corresponding `before_location` or `after_location` cell empty. The CSV columns are unchanged.
- When the stated room changes, `fields` includes `location`. Redaction clears both titles and both locations. The field names and the JSON flag remain available without revealing the room.
- For compatibility with sparse exports, an omitted `SUMMARY` still uses the master title. A present but empty title stays empty. An exception with neither `DTEND` nor `DURATION` still uses the master's duration. These assumptions can mask changes to a title or duration that a client treats as cleared.

[Reproduce the location comparison](verification.md#an-exception-with-no-room)

## Pairing in order

1. Collect VEVENTs by UID. Exclude unsupported groups and any matching UID in the other file. If the UID itself is missing, only that record can be excluded.
2. Expand each recurrence in the relevant zone. Point RDATEs add slots. An RDATE repeating a generated instant keeps the original zone so that a nominal one-day duration follows that zone through clock changes. EXDATEs remove slots. Cancelled exceptions suppress slots. A moved override retains its original slot and can enter or leave the window. If an override enters the window, its original time must belong to the series even when outside the window.
3. Pair individual events by `uid`. Within a recurring UID, pair exact original slots (`slot`), then unambiguous actual starts (`start`).
4. For unpaired timed occurrences in the same UID, match two starts within 12 hours only if both are each other's sole remaining candidate (`nearby`). These are heuristic matches. Verify them, especially after rescheduling a dense series.
5. If suggestions are enabled, consider nonempty titles only for UIDs absent from the other file. Match unique normalized titles, places and exact times (`content`), then mutually unique starts within 12 hours with the same title, place and duration (`similar`). Normalization uses Unicode NFC and collapses whitespace. It preserves letter case. All such pairs require manual review.
6. Emit unmatched records (`none`). There is no writeback or automatic deduplication.

The elapsed duration from `DTEND` is fixed across a recurring series. A nominal `DURATION:P1D` instead follows a local calendar day and can be shorter or longer than 24 hours. A timed appointment with no explicit end has zero duration. An all-day appointment without an end covers one date.

If `DTSTART` falls outside the recurrence rule, [RFC 5545 §3.8.5.3](https://www.rfc-editor.org/rfc/rfc5545#section-3.8.5.3) leaves the generated set undefined. Such a series is excluded with a `rule` notice. A Monday start followed by `BYDAY=TU;COUNT=3` could otherwise be read as four meetings. Out-of-range rule values are rejected before expansion.

## Partial reports

An excluded UID can represent hundreds of dates. Read `notices` before drawing conclusions from a low difference count. Exit 3 marks a partial report. Informational notes with `skipped: 0` disclose assumptions such as floating timestamps or ignored VTIMEZONE declarations. Only the first 30 notices appear in the browser list. JSON includes the rest.

Inputs are limited to 10 MiB and 12,000 VEVENTs per file. Selected fields are capped at 128 KiB of UTF-16 code units per unfolded line and scalar text at 2,048 code units. Expanded output is capped at 25,000 starts and 4,000,000 combined title and location code units per side. The rules engine limits candidate and period work. A worker exceeding 20 seconds is stopped.

CSV cells are quoted. Text beginning with a spreadsheet formula prefix is escaped with a leading apostrophe. Exported titles and locations can still be sensitive. Redaction is optional and leaves times and zones visible.
