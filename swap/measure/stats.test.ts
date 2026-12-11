// Tests for stats.ts. Run with: npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { percentile } from "./stats.ts";

test("percentile follows the nearest-rank method", () => {
  // The worked example for the nearest-rank method on Wikipedia's "Percentile" page
  const values = [15, 20, 35, 40, 50];
  assert.equal(percentile(values, 5), 15);
  assert.equal(percentile(values, 30), 20);
  assert.equal(percentile(values, 40), 20);
  assert.equal(percentile(values, 50), 35);
  assert.equal(percentile(values, 100), 50);
});

test("percentile sorts its input and doesn't change it", () => {
  const values = [50, 15, 40, 20, 35];
  assert.equal(percentile(values, 50), 35);
  assert.deepEqual(values, [50, 15, 40, 20, 35]);
});

test("p50 of an even count is the lower middle value; p95 of 20 is the 19th", () => {
  const values = Array.from({ length: 20 }, (_, i) => i + 1);
  assert.equal(percentile(values, 50), 10);
  assert.equal(percentile(values, 95), 19);
  assert.equal(
    percentile(
      Array.from({ length: 125 }, (_, i) => i + 1),
      95,
    ),
    119,
  );
});

test("percentile refuses an empty list or a bad p", () => {
  assert.throws(() => percentile([], 50), /no values/);
  assert.throws(() => percentile([1], 0), /1 to 100/);
  assert.throws(() => percentile([1], 95.5), /1 to 100/);
});
