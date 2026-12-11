import assert from "node:assert/strict";
import { test } from "node:test";
import { NODE_CKB_TARGET, topUpAmount } from "./top-up.ts";

const ckb = (n: bigint) => n * 100_000_000n;

test("an empty node gets the whole 260 CKB", () => {
  assert.equal(topUpAmount(0n), ckb(260n));
});

test("a node at or above the target needs nothing", () => {
  assert.equal(topUpAmount(NODE_CKB_TARGET), 0n);
  assert.equal(topUpAmount(ckb(1_000n)), 0n);
});

test("a node part of the way there gets the rest", () => {
  assert.equal(topUpAmount(ckb(150n)), ckb(110n));
});

test("a small shortfall still sends one whole 61 CKB cell", () => {
  assert.equal(topUpAmount(ckb(220n)), ckb(61n));
});
