import test from "node:test";
import type { TestContext } from "node:test";
import assert from "node:assert/strict";
import { readBytes } from "../src/web/file.ts";
import { decode, Problem } from "../src/model.ts";

const wholeSecond = Date.UTC(2026, 2, 8);
const selected = (lastModified = wholeSecond) => new File(["example"], "sample.ics", { lastModified });
const missing = () => new DOMException("File missing", "NotFoundError");

function clock(t: TestContext, elapsed = 5) {
  let now = 0;
  t.mock.method(performance, "now", () => now);
  return t.mock.method(globalThis, "setTimeout", (run: () => void, delay: number) => {
    assert.equal(delay, 5);
    now += elapsed;
    run();
  });
}

test("a transient NotFoundError retries the same selected File", async t => {
  const wait = clock(t);
  const file = selected();
  const controller = new AbortController();
  let calls = 0;
  t.mock.method(file, "arrayBuffer", async function (this: File) {
    assert.equal(this, file);
    if (++calls <= 3) throw missing();
    return File.prototype.arrayBuffer.call(this);
  });
  const result = await readBytes(file, controller.signal);
  assert.equal(new TextDecoder().decode(result), "example");
  assert.equal(calls, 4);
  assert.equal(wait.mock.callCount(), 3);
});

test("other failures and timestamps with milliseconds do not retry", async t => {
  const wait = clock(t);
  for (const [file, error] of [
    [selected(wholeSecond + 1), missing()],
    [selected(), new DOMException("Denied", "NotAllowedError")],
    [selected(), new DOMException("Read failed", "NotReadableError")],
    [selected(), new Error("NotFoundError")],
  ] as const) {
    const read = t.mock.method(file, "arrayBuffer", async () => { throw error; });
    await assert.rejects(readBytes(file, new AbortController().signal), e => e === error);
    assert.equal(read.mock.callCount(), 1);
  }
  const invalid = new File([new Uint8Array([255])], "invalid.ics", { lastModified: wholeSecond });
  const bytes = await readBytes(invalid, new AbortController().signal);
  assert.throws(() => decode(new Uint8Array(bytes), "before"),
    e => e instanceof Problem && e.code === "encoding" && e.side === "before");
  assert.equal(wait.mock.callCount(), 0);
});

test("persistent missing files stop at 16 attempts, including the initial read", async t => {
  const wait = clock(t);
  const file = selected();
  const error = missing();
  const read = t.mock.method(file, "arrayBuffer", async () => { throw error; });
  await assert.rejects(readBytes(file, new AbortController().signal), e => e === error);
  assert.equal(read.mock.callCount(), 16);
  assert.equal(wait.mock.callCount(), 15);
});

test("a suspended timer cannot resume a retry at or after 500 ms", async t => {
  const wait = clock(t, 500);
  const file = selected();
  const error = missing();
  const read = t.mock.method(file, "arrayBuffer", async () => { throw error; });
  await assert.rejects(readBytes(file, new AbortController().signal), e => e === error);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(wait.mock.callCount(), 1);
});

test("cancelling a comparison stops retries and pending reads", async t => {
  const wait = clock(t);
  const controller = new AbortController();
  const file = selected();
  const error = missing();
  const read = t.mock.method(file, "arrayBuffer", async () => {
    controller.abort();
    throw error;
  });
  await assert.rejects(readBytes(file, controller.signal), e => e === error);
  await assert.rejects(readBytes(file, controller.signal), e => e === controller.signal.reason);
  assert.equal(read.mock.callCount(), 1);
  assert.equal(wait.mock.callCount(), 0);
});
