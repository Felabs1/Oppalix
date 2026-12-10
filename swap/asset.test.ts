// Tests for asset.ts and the amount formatting in format.ts. Run with: npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { CWBTC, encodeScript, UNIT } from "./asset.ts";
import { formatAmount } from "./format.ts";

test("encodeScript produces the exact bytes parse_invoice returns for cWBTC", () => {
  // udt_script exactly as parse_invoice returned it for a cWBTC invoice on our Testnet nodes
  const real =
    "0x5900000010000000300000003100000025c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb01240000009a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000";
  assert.equal(encodeScript(CWBTC), real);
});

test("formatAmount writes 8-decimal amounts without trailing zeros", () => {
  assert.equal(formatAmount(10n * UNIT), "10");
  assert.equal(formatAmount(UNIT / 10n), "0.1");
  assert.equal(formatAmount(1n), "0.00000001");
  assert.equal(formatAmount(0n), "0");
  assert.equal(formatAmount(85_000_000_000n), "850");
});
