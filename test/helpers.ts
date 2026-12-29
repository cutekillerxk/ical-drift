import { compare } from "../src/compare.ts";
import type { Options } from "../src/model.ts";

export const opts: Options = { from: "2026-03-01", to: "2026-03-31", zone: "America/New_York" };
export const cal = (...events: string[]) => ["BEGIN:VCALENDAR", "VERSION:2.0", ...events, "END:VCALENDAR", ""].join("\r\n");
export const ev = (...props: string[]) => ["BEGIN:VEVENT", ...props, "END:VEVENT"].join("\r\n");
export const one = (dt = "DTSTART:20260301T130000Z", uid = "1", ...fields: string[]) =>
  ev("UID:" + uid, "SUMMARY:Example", dt, ...fields);
export const compareFiles = (before: string, after = before, options: Partial<Options> = {}) =>
  compare({ before, after, options: { ...opts, ...options } });
export const inspect = (event: string, options: Partial<Options> = {}) =>
  compareFiles(cal(event), cal(), options);
