import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { build, transform } from "esbuild";

const read = file => readFile(file, "utf8");
const sha = text => createHash("sha256").update(text).digest("base64");
const notices = [await read("LICENSE"), await read("THIRD_PARTY_NOTICES.txt")].join("\n");
await Promise.all(["dist", "build"].map(dir => mkdir(dir, { recursive: true })));

async function browser(entry, define) {
  const result = await build({
    entryPoints: [entry], write: false, bundle: true, minify: true, target: "es2022",
    platform: "browser", format: "iife", charset: "utf8", legalComments: "none", define,
  });
  return result.outputFiles[0].text.trimEnd();
}

const worker = await browser("src/worker.ts");
const app = await browser("src/web/app.ts", {
  __WORKER_SCRIPT__: JSON.stringify(worker),
  __LICENSES__: JSON.stringify(notices),
});
const js = app.replace(/<\/script/gi, "<\\/script");
const css = (await transform(await read("src/web/style.css"), { loader: "css", minify: true })).code.trimEnd();
const html = (await read("src/web/index.html"))
  .replace("{{CSS_HASH}}", sha(css)).replace("{{JS_HASH}}", sha(js))
  .replace("{{CSS}}", () => css).replace("{{JS}}", () => js);
await writeFile("dist/index.html", html);
await writeFile("dist/.nojekyll", "");
await build({
  entryPoints: ["src/cli.ts"], outfile: "build/ical-drift.mjs", platform: "node",
  target: "node22", bundle: true, format: "esm", minify: false,
  legalComments: "inline", charset: "utf8", footer: { js: "\n/*\n" + notices.replaceAll("*/", "* /") + "\n*/" },
});
console.log(`Built dist/index.html (${Math.ceil(Buffer.byteLength(html) / 1024)} KiB) and build/ical-drift.mjs`);
