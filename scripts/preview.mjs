import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

export async function preview(port = 0) {
  const page = await readFile("dist/index.html");
  const server = createServer((req, res) => {
    const pathname = req.url.split("?")[0];
    if (!["/", "/index.html", "/ical-drift/", "/ical-drift/index.html"].includes(pathname)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    res.end(page);
  });
  await new Promise((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}/ical-drift/` };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await preview(Number(process.env.PORT || 4173));
  console.log("iCal Drift · " + url);
}
