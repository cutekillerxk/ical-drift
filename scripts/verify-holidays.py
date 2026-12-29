"""Optional cross-check of pinned public holiday feeds. No user files needed.

Run after npm run build. See docs/holidays.md for the environment and interpretation.
"""
import argparse
from datetime import date, timedelta
from hashlib import sha256
import json
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory
from urllib.request import urlopen

from icalendar import Calendar

ROOT = Path(__file__).resolve().parents[1]
SOURCES = {
    "209fbfe": (
        "lanceliao/china-holiday-calender", "holidayCal.ics", "209fbfe71a5bd3640cddacc8ad22899716f6693e",
        "5a785a6806e92d1b52db2fda74ad4d598ea8ff73a8a1c01da5d5de9dcf4829f2",
    ),
    "7b4d38d": (
        "lanceliao/china-holiday-calender", "holidayCal.ics", "7b4d38dc5416e1d7b7942be6b8f1f1c7cc6c1c81",
        "47df44bfe5367dba1491345e55618a4a3cb669f2c63c4d5803ff94e2caa54de8",
    ),
    "2f65c4a": (
        "lanceliao/china-holiday-calender", "holidayCal.ics", "2f65c4a05e8bab081ce1b4d12c20543bea1917c5",
        "725e84b9f7f18c3601d143a1d6b8aa16aa0c7d294c33d02d4caaca0e9d9685da",
    ),
    "d498762": (
        "lanceliao/china-holiday-calender", "holidayCal.ics", "d498762870c0fe394aa56be9547026ff62d8d9c4",
        "a1b0d4ca8889a77ed760b337dd683f7e913abb744f4452efb5af77d7b370252f",
    ),
    "dd00a8d": (
        "lanceliao/china-holiday-calender", "holidayCal.ics", "dd00a8d026decd6bebf5f67b49184663722a0ecc",
        "949023f2fb2ae0e82a9b8df9237953bd3608eef1b66fc5333dffffd88526951a",
    ),
    "345e885": (
        "YangH9/ChinaCalendar", "cal_holiday.ics", "345e88527cbee7dd781c9a8f8b95c470c7ed06b5",
        "1a3c9ea23c12a5d602a1cd5ca0a0191a681839296adf13fd4d9698a48c416aff",
    ),
    "y1-345e885": (
        "YangH9/ChinaCalendar", "cal_holiday_1.ics", "345e88527cbee7dd781c9a8f8b95c470c7ed06b5",
        "1b9d11b45f19e5323eca594b4d9272661a0f039431efd81fdd7abc9aad1379a5",
    ),
    "0dfaa3c": (
        "YangH9/ChinaCalendar", "cal_holiday.ics", "0dfaa3cc6965e265b95bad7cecb7583559479cd9",
        "00ad6723b76e32a386bf6cd664cd7a38618065c559e68d327fc0db08b54f743e",
    ),
    "y1-0dfaa3c": (
        "YangH9/ChinaCalendar", "cal_holiday_1.ics", "0dfaa3cc6965e265b95bad7cecb7583559479cd9",
        "e298a248313a2e18b8bedec071e9f6a8a848ad387f380489a6ab81db0740a098",
    ),
}


def load(directory, download):
    calendars = {}
    for key, (project, name, commit, digest) in SOURCES.items():
        path = directory / (key + ".ics")
        if download:
            url = f"https://raw.githubusercontent.com/{project}/{commit}/{name}"
            with urlopen(url, timeout=45) as response:
                data = response.read(1024 * 1024)
        else:
            data = path.read_bytes()
        if sha256(data).hexdigest() != digest:
            raise ValueError(f"{key}: unexpected file digest")
        if download:
            path.write_bytes(data)

        # These specific feeds use individual VEVENTs with explicit end dates.
        # Match by UID and compare decoded fields, independently of the Node parser.
        records = {}
        for event in Calendar.from_ical(data).walk("VEVENT"):
            uid = str(event["UID"])
            assert uid not in records
            assert all(k not in event for k in ("RRULE", "RDATE", "EXDATE", "RECURRENCE-ID"))
            records[uid] = (
                event.decoded("dtstart"), event.decoded("dtend"),
                str(event.get("summary", "")), str(event.get("location", "")),
            )
        calendars[key] = records
    return calendars


def verify(directory, download):
    calendars = load(directory, download)

    def compare(a, b, start, end, status, strict=False):
        args = [
            "node", str(ROOT / "build" / "ical-drift.mjs"),
            str(directory / (a + ".ics")), str(directory / (b + ".ics")),
            "--redact", "--check", "--zone", "Asia/Shanghai", "--format", "json",
            "--from", f"{start}-01-01", "--to", f"{end}-12-31",
        ]
        if strict:
            args.append("--strict-uid")
        result = subprocess.run(args, capture_output=True, timeout=40)
        assert result.returncode == status, (a, b, result.returncode, result.stderr[:180])
        return json.loads(result.stdout)

    old, new = calendars["7b4d38d"], calendars["2f65c4a"]
    assert old == calendars["209fbfe"]  # the alarm edit leaves these fields unchanged
    assert old.keys() == new.keys()
    bad = []
    for index, (uid, (start, end, title, location)) in enumerate(old.items(), 1):
        if type(start) is date and start == end:
            assert new[uid] == (start, start + timedelta(days=1), title, location)
            bad.append((index, start, uid))
        else:
            assert old[uid] == new[uid]
    assert len(bad) == 86
    for a, b, side in [("7b4d38d", "2f65c4a", "before"), ("2f65c4a", "7b4d38d", "after")]:
        report = compare(a, b, 2024, 2024, 3)
        notes = [n for n in report["notices"] if n["code"] == "all-day-end"]
        assert sum(n["code"] == "counterpart" for n in report["notices"]) == 86
        assert report["totals"]["same"] == len(report["rows"]) == 8
        assert report["before"]["skipped"] == report["after"]["skipped"] == 86
        for note, (number, start, uid) in zip(sorted(notes, key=lambda n: n["event"]), bad, strict=True):
            assert note["event"] == number and note["side"] == side
            assert not any(k in note for k in ("title", "uid", "detail"))
            detail = note["allDayEnd"]
            assert detail["date"] == start.isoformat()
            assert detail["oneDayEnd"] == (start + timedelta(days=1)).isoformat()
            assert ("other" in detail) == (start.year == 2024)
            if start.year == 2024:
                assert detail["other"] == dict(
                    event=list(new).index(uid) + 1, start=start.isoformat(), end=new[uid][1].isoformat(),
                )
        assert sum("other" in n["allDayEnd"] for n in notes) == 28
        print(side, "86 equal-date records, 28 in 2024. Dates and file positions agree.")

    a, b = "y1-345e885", "y1-0dfaa3c"
    assert not set(calendars[a]).intersection(calendars[b])
    assert sorted(calendars[a].values()) == sorted(calendars[b].values()) and len(calendars[a]) == 24
    suggested = compare(a, b, 2025, 2026, 1)
    assert suggested["totals"]["review"] == len(suggested["rows"]) == 24
    assert all(not row["fields"] and row["pairing"] == "content" for row in suggested["rows"])
    strict = compare(a, b, 2025, 2026, 1, strict=True)
    assert strict["totals"]["added"] == strict["totals"]["missing"] == 24
    control = compare("345e885", "0dfaa3c", 2025, 2026, 0)
    assert control["totals"]["same"] == len(control["rows"]) == 72
    assert calendars["345e885"] == calendars["0dfaa3c"]
    print("24 regenerated IDs. 24 review pairs, 48 strict rows and 72 unchanged in a companion feed.")

    a, b = "d498762", "dd00a8d"
    for uid, record in calendars[a].items():
        if record[0].year == 2026:
            assert calendars[b][uid] == record
    assert sum(v[0].year == 2026 for v in calendars[a].values()) == 39
    assert sum(v[0].year == 2027 and k not in calendars[a] for k, v in calendars[b].items()) == 34
    narrow = compare(a, b, 2026, 2026, 0)
    assert narrow["totals"]["same"] == len(narrow["rows"]) == 39
    wide = compare(a, b, 2026, 2027, 1)
    assert wide["totals"]["same"] == 39 and wide["totals"]["added"] == 34
    print("Window check. 39 unchanged starts in 2026, then 34 additional starts in 2027.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--download", action="store_true", help="fetch the nine public files into a temporary directory")
    mode.add_argument("--files", type=Path, help="use local copies named <source key>.ics")
    args = parser.parse_args()
    if not __debug__:
        parser.error("Run with assertions enabled.")
    if args.download:
        with TemporaryDirectory() as folder:
            verify(Path(folder), True)
    else:
        verify(args.files, False)
