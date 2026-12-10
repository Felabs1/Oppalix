import assert from "node:assert/strict";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { appendToLog, loadLog } from "./store.ts";

function freshLogPath(): string {
  return join(mkdtempSync(join(tmpdir(), "oppalix-store-")), "data", "swaps.log");
}

test("a missing log loads as empty and its folder is created", () => {
  const path = freshLogPath();
  assert.deepEqual(loadLog(path), { lines: [], droppedLastLine: false });
  appendToLog(path, { type: "first" }); // would throw if the folder were missing
});

test("lines come back in the order they were written", () => {
  const path = freshLogPath();
  loadLog(path);
  appendToLog(path, { n: 1 });
  appendToLog(path, { n: 2, note: "CKB → cWBTC" }); // multi-byte characters
  appendToLog(path, { n: 3 });
  assert.deepEqual(loadLog(path), {
    lines: [{ n: 1 }, { n: 2, note: "CKB → cWBTC" }, { n: 3 }],
    droppedLastLine: false,
  });
});

test("a cut-off last line is dropped and removed, so the next line starts clean", () => {
  const path = freshLogPath();
  loadLog(path);
  appendToLog(path, { n: 1, note: "→" });
  appendFileSync(path, '{"n":2,"no'); // a crash part-way through a write
  assert.deepEqual(loadLog(path), { lines: [{ n: 1, note: "→" }], droppedLastLine: true });
  appendToLog(path, { n: 3 });
  assert.deepEqual(loadLog(path), { lines: [{ n: 1, note: "→" }, { n: 3 }], droppedLastLine: false });
});

test("a complete last line that isn't valid JSON is dropped too", () => {
  const path = freshLogPath();
  loadLog(path);
  appendToLog(path, { n: 1 });
  appendFileSync(path, "{not json}\n");
  assert.deepEqual(loadLog(path), { lines: [{ n: 1 }], droppedLastLine: true });
  assert.equal(readFileSync(path, "utf8"), '{"n":1}\n');
});

test("a bad line before the last one stops the load", () => {
  const path = freshLogPath();
  loadLog(path);
  writeFileSync(path, '{"n":1}\n{bad}\n{"n":3}\n');
  assert.throws(() => loadLog(path), /damaged at line 2/);
});
