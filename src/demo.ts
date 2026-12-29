import type { Request } from "./model.ts";

// Synthetic exports. UTC 14:00 and New York 09:00 stop agreeing on March 14.
function calendar(entries: string) {
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//iCal Drift//Migration example//EN",
    entries.trim().replaceAll("BEGIN:VEVENT\n", "BEGIN:VEVENT\nDTSTAMP:20261228T120000Z\n"),
    "END:VCALENDAR", "",
  ].join("\n").replaceAll("\n", "\r\n");
}

const unchanged = `BEGIN:VEVENT
UID:retreat@example.invalid
SUMMARY:Team retreat
DTSTART;VALUE=DATE:20270319
DTEND;VALUE=DATE:20270321
END:VEVENT`;

// The first file is deliberately invalid. Keep one comparable event too.
const dayFile = (end: string) => calendar(`
BEGIN:VEVENT
UID:leap@example.invalid
SUMMARY:Office closed
DTSTART;VALUE=DATE:20280229
DTEND;VALUE=DATE:${end}
END:VEVENT
BEGIN:VEVENT
UID:handover@example.invalid
SUMMARY:Shift handover
DTSTART:20280228T083000Z
DURATION:PT15M
END:VEVENT`);

export const allDayDemo: Request = {
  options: { from: "2028-02-28", to: "2028-03-01", zone: "UTC" },
  before: dayFile("20280229"),
  after: dayFile("20280301"),
};

export const demo: Request = {
  options: { from: "2027-03-01", to: "2027-03-31", zone: "America/New_York", suggest: true },
  before: calendar(`
BEGIN:VEVENT
UID:weekly@example.invalid
SUMMARY:Design review
DTSTART;TZID=America/New_York:20270308T090000
DURATION:PT1H30M
RRULE:FREQ=WEEKLY;COUNT=3
EXDATE;TZID=America/New_York:20270322T090000
END:VEVENT
BEGIN:VEVENT
UID:research@example.invalid
SUMMARY:Research check-in
DTSTART;TZID=America/New_York:20270309T133000
DURATION:PT30M
RRULE:FREQ=WEEKLY;COUNT=3
END:VEVENT
BEGIN:VEVENT
UID:research@example.invalid
SUMMARY:Research check-in
RECURRENCE-ID;TZID=America/New_York:20270316T133000
DTSTART;TZID=America/New_York:20270317T133000
DURATION:PT30M
END:VEVENT
BEGIN:VEVENT
UID:studio@example.invalid
SUMMARY:Studio walkthrough
DTSTART:20270318T200000Z
DTEND:20270318T210000Z
LOCATION:Building 4
END:VEVENT
BEGIN:VEVENT
UID:launch@example.invalid
SUMMARY:Launch notes
DTSTART:20270324T140000Z
DURATION:PT30M
END:VEVENT
${unchanged}`),
  after: calendar(`
BEGIN:VEVENT
UID:weekly@example.invalid
SUMMARY:Design review
DTSTART:20270308T140000Z
DURATION:PT1H30M
RRULE:FREQ=WEEKLY;COUNT=3
END:VEVENT
BEGIN:VEVENT
UID:research@example.invalid
SUMMARY:Research check-in
DTSTART;TZID=America/New_York:20270309T133000
DURATION:PT30M
RRULE:FREQ=WEEKLY;COUNT=3
EXDATE;TZID=America/New_York:20270323T133000
END:VEVENT
BEGIN:VEVENT
UID:studio@example.invalid
SUMMARY:Studio walkthrough
DTSTART:20270318T200000Z
DTEND:20270318T210000Z
LOCATION:Building 7
END:VEVENT
BEGIN:VEVENT
UID:regenerated-1@example.invalid
SUMMARY:Launch notes
DTSTART:20270324T140000Z
DURATION:PT30M
END:VEVENT
${unchanged}`),
};
