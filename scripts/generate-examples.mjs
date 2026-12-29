import { mkdir, writeFile } from "node:fs/promises";
import { allDayDemo, demo } from "../src/demo.ts";

await mkdir("examples", { recursive: true });
for (const side of ["before", "after"]) {
  await writeFile(`examples/${side}.ics`, demo[side]);
  await writeFile(`examples/all-day-${side}.ics`, allDayDemo[side]);
}
