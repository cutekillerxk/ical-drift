import { mkdir, writeFile } from "node:fs/promises";
import { demo } from "../src/demo.ts";

await mkdir("examples", { recursive: true });
for (const side of ["before", "after"]) {
  await writeFile(`examples/${side}.ics`, demo[side]);
}
