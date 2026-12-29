"""Compare iCal Drift with a Python recurrence expansion, using only synthetic meetings.

From a checkout, build the CLI first. Choose tzdata matching 'node -p process.versions.tz'.
Example for IANA 2026b:
    uv run --with python-dateutil==2.9.0.post0 --with tzdata==2026.2 python scripts/verify-zones.py
"""
from collections import Counter
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from zoneinfo import ZoneInfo, reset_tzpath

from dateutil.rrule import rrulestr
import tzdata

ZONES = (
    "America/New_York", "Australia/Lord_Howe", "Asia/Kathmandu", "Africa/Casablanca",
    "Europe/Berlin", "Pacific/Chatham", "Etc/UTC",
)
RULES = (
    ("20260101T090000", "FREQ=DAILY;INTERVAL=5;COUNT=132"),
    ("20260102T230000", "FREQ=WEEKLY;BYDAY=MO,FR;COUNT=109"),
    ("20260130T091500", "FREQ=MONTHLY;BYDAY=-1FR;COUNT=22"),
    ("20260101T080000", "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=1;COUNT=20"),
    ("20260131T160000", "FREQ=MONTHLY;COUNT=12"),
    ("20260101T000000", "FREQ=YEARLY;BYMONTH=1,4;BYMONTHDAY=1;COUNT=4"),
    ("20260102T224500", "FREQ=WEEKLY;INTERVAL=2;BYDAY=WE,FR;WKST=SU;COUNT=87"),
    ("20260101T233000", "FREQ=DAILY;INTERVAL=14;UNTIL=20271109T040000Z"),
)


def event(uid, properties):
    return ["BEGIN:VEVENT", "UID:" + uid, "SUMMARY:" + uid, "DTSTAMP:20251226T120000Z",
            *properties, "DURATION:PT1H", "END:VEVENT"]


def calendar(events):
    return "\r\n".join(["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Example//EN",
                        *events, "END:VCALENDAR", ""]).encode("utf-8")


def gap_series():
    # All seven gaps fall on Sundays. Include half-hour jumps, midnight
    # transitions and a transition that crosses the hour at minute 45.
    for zone, stamp in (
        ("America/New_York", "20260308T020719"), ("America/Santiago", "20260906T000719"),
        ("Europe/Berlin", "20260329T020719"), ("Australia/Lord_Howe", "20261004T020719"),
        ("Pacific/Chatham", "20260927T025219"), ("Africa/Casablanca", "20260322T020719"),
        ("Asia/Beirut", "20260329T000719"),
    ):
        start = datetime.strptime(stamp, "%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo(zone))
        if start.astimezone(timezone.utc).astimezone(start.tzinfo) == start:
            raise SystemExit(f"Expected a clock gap at {stamp} in {zone}. Check the time zone data.")

        def until(days):
            return (start + timedelta(days=days)).astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")

        for rule in (
            "FREQ=DAILY;COUNT=1", "FREQ=DAILY;COUNT=9", "FREQ=DAILY;COUNT=4;INTERVAL=3",
            "FREQ=WEEKLY;COUNT=5;BYDAY=SU", "FREQ=WEEKLY;BYDAY=MO,SU;INTERVAL=2;WKST=SU;COUNT=13",
            "FREQ=WEEKLY;INTERVAL=3;COUNT=12", "FREQ=DAILY;UNTIL=" + until(30),
            "FREQ=DAILY;UNTIL=" + until(0), "FREQ=WEEKLY;UNTIL=" + until(14),
            "FREQ=MONTHLY;COUNT=4", f"FREQ=MONTHLY;BYMONTHDAY={start.day};COUNT=3",
            f"FREQ=MONTHLY;BYDAY={(start.day - 1) // 7 + 1}SU;COUNT=4",
            f"FREQ=DAILY;BYHOUR={start.hour};BYMINUTE={start.minute};BYSECOND=19;COUNT=5",
            f"FREQ=YEARLY;BYMONTH={start.month};BYMONTHDAY={start.day};COUNT=2",
        ):
            yield zone, stamp, rule


def fixtures(series):
    before, after = [], []
    expected = 0
    for i, (zone, stamp, rule) in enumerate(series):
        uid = f"check-{i}-{zone}"
        start = datetime.strptime(stamp, "%Y%m%dT%H%M%S").replace(tzinfo=ZoneInfo(zone))
        stamps = [dt.astimezone(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
                  for dt in rrulestr(rule, dtstart=start)]
        expected += sum("20260101" <= value < "20280101" for value in stamps)
        before += event(uid, [f"DTSTART;TZID={zone}:{stamp}", "RRULE:" + rule])
        after += event(uid, ["DTSTART:" + stamps[0], *("RDATE:" + dt for dt in stamps[1:])])
    return calendar(before), calendar(after), expected


def main():
    # Ignore system tzfiles so the explicitly selected Python wheel controls the reference.
    reset_tzpath(())
    ZoneInfo.clear_cache()
    version = subprocess.check_output(["node", "-p", "process.versions.tz"], text=True).strip()
    print(f"Node {version}, Python {tzdata.IANA_VERSION}")
    if version != tzdata.IANA_VERSION:
        print("Different timezone databases. Rerun with matching versions before diagnosing shifts.")
    binary = Path(__file__).resolve().parents[1] / "build" / "ical-drift.mjs"
    if not binary.is_file():
        raise SystemExit("Run npm run build before checking the bundled CLI.")
    base = [(zone, stamp, rule) for zone in ZONES for stamp, rule in RULES]
    check(binary, "Standard", base)
    check(binary, "Gap DTSTART", list(gap_series()))


def check(binary, label, series):
    left, right, count = fixtures(series)
    with TemporaryDirectory() as tmp:
        a, b = Path(tmp) / "rules.ics", Path(tmp) / "utc.ics"
        a.write_bytes(left)
        b.write_bytes(right)
        run = subprocess.run(
            ["node", str(binary), str(a), str(b), "--from", "2026-01-01", "--to", "2027-12-31",
             "--zone", "UTC", "--format", "json"],
            stdout=subprocess.PIPE, timeout=45, check=True,
        )
    report = json.loads(run.stdout)
    print(f"{label}, {len(series)} series, {count} expected occurrences", report["totals"])
    if count != report["totals"]["same"] or count != len(report["rows"]):
        changed = Counter((r["before"] or r["after"])["zone"]
                          for r in report["rows"] if r["kind"] != "same")
        raise SystemExit(f"Mismatched occurrence counts by source zone: {dict(changed)}")


if __name__ == "__main__":
    main()
