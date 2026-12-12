// Tests for summary.ts. Run with: npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { countOf, type RoundEnd, type SwapRecord, summarizeRound } from "./summary.ts";

const completed = (total: number, ckb: bigint): SwapRecord => ({
  ckbAmount: ckb,
  cwbtcAmount: 3n,
  at: { started: 40, paid: 45, payout_held: total - 260, settled: total - 5, completed: total },
});
const records: SwapRecord[] = [
  completed(800, 95n),
  completed(1000, 95n),
  completed(900, 96n),
  { at: { started: 50 }, error: "timed out waiting for trader's invoice to become Received", cleanup: "cancelled" },
];
const end: RoundEnd = { wallMs: 2000, paidCkb: 286n, receivedCwbtc: 9n, tlcsLeft: 0, serviceStages: { completed: 3 } };

test("summarizeRound counts only completed swaps for speed and latency", () => {
  const s = summarizeRound("burst of 4", records, end);
  assert.equal(s.swaps, 4);
  assert.equal(s.completed, 3);
  assert.equal(s.swapsPerSecond, 1.5);
  assert.equal(s.medianMs, 900);
  assert.equal(s.p95Ms, 1000);
  assert.equal(s.stageMedianMs["quote and start (steps 1-4)"], 40);
  assert.equal(s.stageMedianMs["maker pays out (6)"], 595);
  assert.equal(s.stageMedianMs["maker settles (8)"], 5);
});

test("summarizeRound groups failures and checks balances against the completed quotes", () => {
  const s = summarizeRound("burst of 4", records, end);
  assert.deepEqual(s.failures, { "timed out waiting for trader's invoice to become Received": 1 });
  assert.equal(s.balancesExact, true);
  assert.equal(summarizeRound("burst of 4", records, { ...end, paidCkb: 287n }).balancesExact, false);
});

test("summarizeRound reports no latency when nothing completed", () => {
  const s = summarizeRound("burst of 1", [records[3]], { ...end, paidCkb: 0n, receivedCwbtc: 0n });
  assert.equal(s.completed, 0);
  assert.equal(s.medianMs, null);
  assert.equal(s.balancesExact, true);
});

test("countOf counts each distinct item", () => {
  assert.deepEqual(countOf(["a", "b", "a"]), { a: 2, b: 1 });
  assert.deepEqual(countOf([]), {});
});
