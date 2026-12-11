import assert from "node:assert/strict";
import { test } from "node:test";
import { minFee, unsignedWitnessBytes } from "./funding-fee.ts";

test("CKB's minimum fee is 1 shannon per byte, rounded up", () => {
  // The cancel transaction 0x43d2a2cc…fc8b: 831 bytes, so at least 831 shannons (it paid 29,680).
  assert.equal(minFee(831), 831n);
  assert.equal(minFee(0), 0n);
});

test("signed witnesses add nothing", () => {
  assert.equal(unsignedWitnessBytes(2, ["0x55000000aa", "0x55000000bb"]), 0);
});

test("an empty witness may still become an 85-byte signature", () => {
  // e.g. the maker's input, signed after the trader submits
  assert.equal(unsignedWitnessBytes(2, ["0x55000000aa", "0x"]), 85);
});

test("a missing witness also needs its 4-byte length header", () => {
  assert.equal(unsignedWitnessBytes(3, ["0x55000000aa"]), 2 * (4 + 85));
});

test("witnesses beyond the inputs are not counted", () => {
  assert.equal(unsignedWitnessBytes(1, ["0x55000000aa", "0x"]), 0);
});
