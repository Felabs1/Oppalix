import assert from "node:assert/strict";
import { test } from "node:test";
import type { Quote } from "../trade/trade-types.ts";
import { dialogTitle, resultLine, stepLabels, stoppedLine } from "./swap-text.ts";

const BUY: Quote = { quoteId: "q1", side: "buy", ckb: 10n * 100_000_000n, cwbtc: 312n, ckbPerBtc: "1", expiresAtMs: 0 };
const SELL: Quote = { ...BUY, side: "sell", ckb: 950_451_270n, cwbtc: 31n };

test("the result names exactly what the trader got and paid", () => {
  assert.equal(resultLine(BUY), "You got 0.00000312 cWBTC for 10 CKB.");
  assert.equal(resultLine(SELL), "You got 9.5045127 CKB for 0.00000031 cWBTC.");
});

test("the title follows the swap: running, complete or stopped", () => {
  assert.equal(dialogTitle({ quote: BUY, done: [] }), "Buying cWBTC");
  assert.equal(dialogTitle({ quote: SELL, done: [] }), "Selling cWBTC");
  assert.equal(dialogTitle({ quote: BUY, done: [], ended: "ok" }), "Swap complete");
  assert.equal(dialogTitle({ quote: BUY, done: [], ended: { error: "timed out" } }), "Swap stopped");
});

test("a stopped swap says why, then what happened to the funds", () => {
  assert.equal(
    stoppedLine({ error: "the maker didn't pay", funds: "Your CKB came back." }),
    "The maker didn't pay. Your CKB came back.",
  );
  assert.equal(stoppedLine({ error: "the quote expired" }), "The quote expired.");
});

test("the steps name the coin each side moves", () => {
  assert.deepEqual(
    stepLabels("sell").map(([step]) => step),
    ["invoiced", "started", "paid", "received", "completed"],
  );
  assert.equal(stepLabels("sell")[3]?.[1], "The CKB arrived");
  assert.equal(stepLabels("buy")[2]?.[1], "Your node checked the maker's invoice and sent the CKB");
});
