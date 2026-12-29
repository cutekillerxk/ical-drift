import { readFile, writeFile } from "node:fs/promises";
const lines = [
  "iCal Drift uses these third-party components under their own licenses.",
  "The unmodified source for the MPL-covered ical.js files is in the linked",
  "package archive, including the lib/ical directory. The Windows zone map",
  "is derived from the global entries of CLDR supplemental/windowsZones.json.",
];
for (const name of ["ical.js", "rrule-temporal", "temporal-polyfill", "temporal-utils", "cldr-core"]) {
  const root = "node_modules/" + name;
  const { version } = JSON.parse(await readFile(root + "/package.json", "utf8"));
  lines.push("", "=".repeat(76), name + " " + version,
    `Source: https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`,
    "", (await readFile(root + "/LICENSE", "utf8")).trim().replace(/\r\n/g, "\n").replace(/[ \t]+$/gm, ""));
}
await writeFile("THIRD_PARTY_NOTICES.txt", lines.join("\n") + "\n");
