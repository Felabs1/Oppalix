import assert from "node:assert/strict";
import { test } from "node:test";
import { CWBTC } from "../../../swap/units/asset.ts";
import { isCwbtc } from "./cwbtc-channel.ts";

test("Testnet cWBTC, in any hex case", () => {
  assert.equal(isCwbtc(CWBTC), true);
  assert.equal(isCwbtc({ ...CWBTC, args: CWBTC.args.toUpperCase().replace("0X", "0x") }), true);
});

test("a CKB channel, or another token", () => {
  assert.equal(isCwbtc(undefined), false);
  assert.equal(isCwbtc({ ...CWBTC, args: `${CWBTC.args.slice(0, -2)}01` }), false);
  assert.equal(isCwbtc({ ...CWBTC, hash_type: "data1" }), false);
});
