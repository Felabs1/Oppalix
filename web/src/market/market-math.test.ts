import assert from "node:assert/strict";
import { test } from "node:test";
import { chartPaths, dayStats, labelIndexes, nearestIndex, niceStep, yOf, yScale } from "./market-math.ts";

const at = (value: number, i: number) => ({ atMs: i * 900_000, value });

test("the 24h change runs from the first close to the live price, and high and low include it", () => {
  const stats = dayStats([at(100, 0), at(120, 1), at(90, 2)], 110);
  assert.deepEqual(stats, { changePct: 10, high: 120, low: 90 });
  assert.equal(dayStats([], 110), undefined);
});

test("grid steps are round numbers", () => {
  assert.equal(niceStep(0.7), 1);
  assert.equal(niceStep(1_400_000), 2_000_000);
  assert.equal(niceStep(2_300_000), 2_500_000);
  assert.equal(niceStep(3_100), 5_000);
  assert.equal(niceStep(6), 10);
});

test("the scale leaves room around the line, with round grid values inside it", () => {
  const scale = yScale([31_210_258, 35_872_848, 35_444_277]);
  assert.ok(scale.lo < 31_210_258 && scale.hi > 35_872_848);
  assert.deepEqual(scale.ticks, [32_000_000, 34_000_000, 36_000_000]);
  assert.equal(yOf(scale.hi, scale), 0);
  assert.equal(yOf(scale.lo, scale), 100);
});

test("a flat line still gets a scale", () => {
  const scale = yScale([500, 500]);
  assert.ok(scale.lo < 500 && scale.hi > 500);
  assert.ok(scale.ticks.length > 0);
});

test("the line crosses the plot from left to right, and the area closes along the bottom", () => {
  const { line, area } = chartPaths([0, 10], { lo: 0, hi: 10, ticks: [] });
  assert.equal(line, "M0.00 100.00 L100.00 0.00");
  assert.equal(area, "M0.00 100.00 L100.00 0.00 L100 100 L0 100 Z");
});

test("time labels spread evenly, with the first and last points labelled", () => {
  assert.deepEqual(labelIndexes(96), [0, 24, 48, 71, 95]);
  assert.deepEqual(labelIndexes(3), [0, 1, 2]);
});

test("hovering picks the nearest point, never one past either end", () => {
  assert.equal(nearestIndex(0.5, 96), 48);
  assert.equal(nearestIndex(-0.2, 96), 0);
  assert.equal(nearestIndex(1.3, 96), 95);
});
