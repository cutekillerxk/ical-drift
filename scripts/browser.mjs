import { mkdir, readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { allDayDemo, demo } from "../src/demo.ts";
import { compare } from "../src/compare.ts";
import { preview } from "./preview.mjs";

const offline = pathToFileURL("dist/index.html").href;
const { server, url } = await preview();
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });
const errors = [];
const external = [];
const save = process.argv.includes("--screenshots");
const desk = { width: 1320, height: 940 };
const phone = { width: 390, height: 844 };
const byteFile = (name, text) => ({ name, mimeType: "text/calendar", buffer: Buffer.from(text) });
const fixture = (s, text = demo[s]) => byteFile(s + ".ics", text);
const viewportList = [320, 360, 390, 540, 615, 656, 755, 756, 810, 881, 1024, 1132, 1280, 1490];

async function newPage(locale, viewport, target) {
  const page = await browser.newPage({ locale, viewport, timezoneId: "America/New_York" });
  page.setDefaultTimeout(7_000);
  page.on("pageerror", e => errors.push(e.message));
  page.on("console", msg => { if (msg.type() === "error") errors.push(msg.text()); });
  page.on("request", r => {
    if (!r.url().startsWith("blob:") && !r.url().startsWith("data:") && !r.url().startsWith(url)
      && r.url() !== offline) external.push(r.url());
  });
  if (target === offline) await page.context().setOffline(true);
  await page.goto(target);
  await page.locator("#workspace").waitFor();
  return page;
}

async function layouts(page) {
  const original = page.viewportSize();
  for (const width of viewportList) {
    await page.setViewportSize({ width, height: 854 });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    assert.equal(overflow, 0, "Horizontal overflow at width " + width);
  }
  await page.setViewportSize(original);
}

async function screenshot(page, name) {
  if (save) await page.screenshot({ path: `artifacts/${name}.png`, fullPage: true });
}

async function download(page, selector) {
  const pending = page.waitForEvent("download");
  await page.locator(selector).click();
  const file = await pending;
  return readFile(await file.path(), "utf8");
}

async function checkDemo(page, zh) {
  const title = zh ? "有 6 处需要核对" : "6 items to check";
  await page.locator('[data-action="demo"]').click();
  await page.locator("#report-heading").waitFor();
  assert.equal(await page.locator("#report-heading").innerText(), title);
  assert.equal(await page.locator(".meeting").count(), 6);
  await page.mouse.move(0, 0);
  await screenshot(page, zh ? "report-zh" : "report");
  await layouts(page);
  await page.locator(".meeting summary").first().click();
  assert.match(await page.locator("details[open]").innerText(), /America\/New_York/);
  await page.locator('[data-filter="shifted"]').click();
  assert.equal(await page.locator(".meeting").count(), 2);
  await page.locator("#query").fill("design");
  assert.equal(await page.locator(".meeting").count(), 1);
  await page.locator('[data-action="export"]').click();
  const report = await download(page, '[data-action="json"]');
  assert.deepEqual(JSON.parse(report), compare(demo));
  await page.locator('[data-action="export"]').click();
  await page.locator("#redact").check();
  const csv = await download(page, '[data-action="csv"]');
  assert.match(csv, /before_start/);
  assert.doesNotMatch(csv, /Design review|Building 4/);
  await page.locator('[data-action="samples"]').click();
  const before = await download(page, '[data-action="demo-before"]');
  assert.equal(before, demo.before);
  await page.keyboard.press("Escape");
  await page.locator(".report-nav button").first().click();
}

async function selectFiles(page, a, b) {
  await page.locator("#file-before").setInputFiles(a);
  await page.locator("#file-after").setInputFiles(b);
  assert.ok(await page.locator("#compare").isEnabled());
}

async function checkAllDay(page, zh) {
  await page.locator('[data-action="all-day"]').click();
  const card = page.locator(".day-problem");
  await card.waitFor();
  assert.match(await card.innerText(), zh ? /全天日程的起止日期相同/ : /ends on its start date/);
  assert.deepEqual(await card.locator("dd").allTextContents(),
    ["2028-02-29", "2028-03-01", "2028-02-29 → 2028-03-01"]);
  assert.match(await page.locator(".partial summary").innerText(), /2 VEVENT|2 条 VEVENT/);
  await layouts(page);
  await page.locator('[data-action="export"]').click();
  await page.locator("#redact").check();
  const report = JSON.parse(await download(page, '[data-action="json"]'));
  assert.equal(report.notices[0].allDayEnd.other.end, "2028-03-01");
  assert.equal(report.notices[0].title, undefined);
  await page.locator('[data-action="samples"]').click();
  for (const side of ["before", "after"]) {
    assert.equal(await download(page, `[data-action="demo-${side}"]`), allDayDemo[side]);
  }
  await page.keyboard.press("Escape");
  await page.locator(".report-nav button").first().click();
}

async function checkDayFilter(page) {
  const both = allDayDemo.before.replace("END:VCALENDAR", [
    "BEGIN:VEVENT", "UID:new-year@example.invalid", "SUMMARY:Last day",
    "DTSTART;VALUE=DATE:20281231", "DTEND;VALUE=DATE:20281231", "END:VEVENT", "END:VCALENDAR",
  ].join("\r\n"));
  await selectFiles(page, fixture("before", both), fixture("after", allDayDemo.after));
  await page.fill("#from", allDayDemo.options.from);
  await page.fill("#to", allDayDemo.options.to);
  await page.fill("#zone", "UTC");
  await page.click("#compare");
  assert.equal(await page.locator("#day-index").innerText(), "1 / 1");
  assert.ok(await page.locator("#day-next").isDisabled());
  await page.selectOption("#day-scope", "all");
  await page.click("#day-next");
  assert.equal(await page.locator("#day-index").innerText(), "2 / 2");
  assert.match(await page.locator(".day-count").innerText(), /outside the selected window/);
  assert.deepEqual(await page.locator(".day-problem dd").allTextContents(), ["2028-12-31", "2029-01-01"]);
  await page.click("#day-prev");
  assert.equal(await page.locator("#day-index").innerText(), "1 / 2");
  await page.locator(".report-nav button").first().click();
}

async function checkLocation(page, zh) {
  await selectFiles(page, "examples/location-before.ics", "examples/location-after.ics");
  for (const field of ["#from", "#to"]) await page.locator(field).fill("2026-03-17");
  await page.locator("#zone").fill("UTC");
  await page.locator("#compare").click();
  await page.locator("#report-heading").waitFor();
  const row = page.locator(".meeting.edited");
  assert.match(await row.innerText(), zh ? /Room 2 → 未注明/ : /Room 2 → Unspecified/);
  await row.locator("summary").click();
  const after = await row.locator(".evidence").last().innerText();
  assert.match(after, zh ? /该次例外未注明地点.*可能沿用/ : /lists no location.*may use the series location/);
  assert.doesNotMatch(after, /Room 2/);
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 0);
  await page.locator('[data-action="export"]').click();
  await page.locator("#redact").check();
  const output = await download(page, zh ? '[data-action="csv"]' : '[data-action="json"]');
  assert.doesNotMatch(output, /Workshop|Room 2/);
  if (zh) assert.match(output, /"edited","slot","location"/);
  else assert.equal(JSON.parse(output).rows[0].after.locationUnspecified, true);
  await page.locator(".report-nav button").first().click();
}

try {
  if (save) await mkdir("artifacts", { recursive: true });
  const page = await newPage("en-US", desk, url);
  await screenshot(page, "home");
  await layouts(page);
  assert.ok(await page.locator("#compare").isDisabled());
  await page.locator('[data-action="help"]').click();
  await page.locator("dialog[open]").waitFor();
  await page.keyboard.press("Escape");
  await checkDemo(page, false);
  await checkAllDay(page, false);
  await checkDayFilter(page);

  await page.locator("#from").fill(demo.options.from);
  await page.locator("#to").fill(demo.options.to);
  await page.locator("#zone").fill("America/New_York");
  await selectFiles(page, fixture("before"), fixture("after"));
  await page.locator('[data-action="swap"]').click();
  await page.locator("#suggest").uncheck();
  await page.locator("#compare").click();
  await page.locator("#report-heading").waitFor();
  assert.equal(await page.locator(".meeting").count(), 7);
  assert.match(await page.locator(".meeting").first().innerText(), /−60 min/);
  await page.locator(".report-nav button").first().click();
  await page.locator("#zone").fill("Fake/Zone");
  await page.locator("#compare").click();
  await page.locator("#problem:not(:empty)").waitFor();
  assert.match(await page.locator("#problem").innerText(), /IANA/);
  await page.locator("#zone").fill("UTC");
  await page.locator("#file-before").setInputFiles(byteFile("bad.ics", "not a calendar"));
  await page.locator("#compare").click();
  await page.locator("#problem:not(:empty)").waitFor();
  assert.match(await page.locator("#problem").innerText(), /Before/);

  const marker = '<img src="https://example.invalid/calendar" onerror="alert(1)">';
  const injection = demo.before.replace("Design review", marker);
  await selectFiles(page, byteFile('"><svg>.ics', injection), fixture("after"));
  await page.locator("#compare").click();
  await page.locator("#report-heading").waitFor();
  assert.equal(await page.locator("img").count(), 0);
  assert.ok((await page.locator("#rows").innerText()).includes(marker));
  await page.locator(".report-nav button").first().click();
  await page.locator("#file-before").setInputFiles("examples/custom-zone.ics");
  await page.locator("#compare").click();
  await page.locator(".partial").waitFor();
  assert.match(await page.locator(".partial").innerText(), /Partial comparison/);
  await page.locator(".report-nav button").first().click();
  await checkLocation(page, false);
  await page.close();

  const mobile = await newPage("zh-CN", phone, offline);
  await screenshot(mobile, "mobile");
  await layouts(mobile);
  await mobile.setViewportSize(desk);
  await screenshot(mobile, "home-zh");
  await checkDemo(mobile, true);
  await mobile.setViewportSize(phone);
  await checkAllDay(mobile, true);
  await selectFiles(mobile, "examples/gap-before.ics", "examples/gap-after.ics");
  await mobile.locator("#from").fill("2026-03-15");
  await mobile.locator("#to").fill("2026-03-15");
  await mobile.locator("#zone").fill("America/New_York");
  await mobile.locator("#compare").click();
  await mobile.locator("#report-heading").waitFor();
  assert.match(await mobile.locator(".meeting").innerText(), /02:30[\s\S]*03:30[\s\S]*\+60 分钟/);
  await mobile.locator(".report-nav button").first().click();
  await checkLocation(mobile, true);
  await mobile.locator('[data-action="language"]').click();
  assert.equal(await mobile.locator("html").getAttribute("lang"), "en");
  await mobile.locator('[data-action="demo"]').click();
  await mobile.locator("#report-heading").waitFor();
  await screenshot(mobile, "mobile-report");
  await mobile.close();

  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("Browser checks passed · English and Chinese · HTTP subpath and offline file · no external requests");
} finally {
  await browser.close();
  server.close();
}
