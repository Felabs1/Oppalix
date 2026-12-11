import assert from "node:assert/strict";
import { test } from "node:test";
import { barrier } from "./barrier.ts";

test("opens once every member has arrived, and reports them all", async () => {
  const b = barrier(3, 1_000);
  assert.deepEqual(await Promise.all([b.arrive(), b.arrive(), b.arrive()]), [3, 3, 3]);
});

test("a member that leaves isn't waited for", async () => {
  const b = barrier(3, 1_000);
  const waiting = [b.arrive(), b.arrive()];
  b.leave();
  assert.deepEqual(await Promise.all(waiting), [2, 2]);
  assert.equal(await b.opened, 2);
});

test("opens at the time limit with whoever has arrived", async () => {
  const b = barrier(3, 20);
  const start = performance.now();
  assert.equal(await b.arrive(), 1);
  assert.ok(performance.now() - start >= 15);
});

test("a late arrival passes straight through with the count at opening", async () => {
  const b = barrier(2, 20);
  assert.equal(await b.arrive(), 1);
  assert.equal(await b.arrive(), 1);
});
