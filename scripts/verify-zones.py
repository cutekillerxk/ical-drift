"""Compare iCal Drift with a Python recurrence expansion, using only synthetic meetings.

From a checkout, build the CLI first. Choose tzdata matching 'node -p process.versions.tz'.
Example for IANA 2026b:
    uv run --with python-dateutil==2.9.0.post0 --with tzdata==2026.2 python scripts/verify-zones.py
"""
from collections import Counter
from datetime import datetime, timezone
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


def fixtures():
    before, after = [], []
    expected = 0
    for zone in ZONES:
        for i, (stamp, rule) in enumerate(RULES):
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
    left, right, count = fixtures()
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
    print(f"{len(ZONES)} zones x {len(RULES)} rules, {count} expected occurrences", report["totals"])
    if count != report["totals"]["same"] or count != len(report["rows"]):
        changed = Counter((r["before"] or r["after"])["zone"]
                          for r in report["rows"] if r["kind"] != "same")
        raise SystemExit(f"Mismatched occurrence counts by source zone: {dict(changed)}")


if __name__ == "__main__":
    main()
