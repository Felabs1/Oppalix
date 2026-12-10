import assert from "node:assert/strict";
import { test } from "node:test";
import { UNIT } from "../units/asset.ts";
import { parsePrices } from "./price.ts";
import { ckbPerBtc, MAX_SWAP_CKB, priceSwap, type Quote, quoteProblem, SPREAD_BPS } from "./quote.ts";

// Binance's real answer on 2026-12-10.
const BINANCE_BODY = [
  { symbol: "BTCUSDT", price: "47445.14000000" },
  { symbol: "CKBUSDT", price: "0.00153200" },
];
const prices = parsePrices(BINANCE_BODY);

test("Binance's prices are read as exact 8-decimal units", () => {
  assert.deepEqual(prices, { btcUsdt: 4_744_514_000_000n, ckbUsdt: 153_200n });
  assert.equal(ckbPerBtc(prices), "30969412.53263707");
});

test("Binance answers we can't read are rejected", () => {
  assert.throws(() => parsePrices({}), /isn't a list/);
  assert.throws(() => parsePrices([BINANCE_BODY[0]]), /no CKBUSDT price/);
  assert.throws(() => parsePrices([BINANCE_BODY[0], { symbol: "CKBUSDT", price: "0.00000000" }]), /price is 0/);
  assert.throws(() => parsePrices([BINANCE_BODY[0], { symbol: "CKBUSDT", price: "0.000153200" }]), /at most 8 places/);
  assert.throws(() => parsePrices([BINANCE_BODY[0], { symbol: "CKBUSDT", price: 0.001532 }]), /at most 8 places/);
});

test("10 CKB buys whole cWBTC units, less the 1% spread, and costs no more than 10 CKB", () => {
  const { ckbAmount, cwbtcAmount, problems } = priceSwap(prices, 10n * UNIT);
  assert.deepEqual(problems, []);
  // 10 CKB is worth $0.01532, which is 32.29 units of BTC before the spread and 31.97 after it.
  assert.equal(cwbtcAmount, 31n);
  assert.ok(ckbAmount <= 10n * UNIT);
  // The CKB charged is exactly the value of 31 units plus the spread, rounded up by less than a shannon.
  const exact = (cwbtcAmount * prices.btcUsdt * 10_000n) / (prices.ckbUsdt * (10_000n - SPREAD_BPS));
  assert.ok(ckbAmount === exact || ckbAmount === exact + 1n);
  // One shannon less would not cover the 31 units.
  assert.ok(((ckbAmount - 1n) * prices.ckbUsdt * (10_000n - SPREAD_BPS)) / (prices.btcUsdt * 10_000n) < cwbtcAmount);
});

test("amounts outside 1 to 100 CKB, or too small for one unit, are refused", () => {
  assert.match(priceSwap(prices, MAX_SWAP_CKB + 1n).problems.join(), /between 1 and 100 CKB/);
  assert.match(priceSwap(prices, UNIT - 1n).problems.join(), /between 1 and 100 CKB/);
  const tinyBtc = { btcUsdt: 1_000_000n * UNIT, ckbUsdt: prices.ckbUsdt }; // BTC at $1,000,000
  assert.match(priceSwap(tinyBtc, UNIT).problems.join(), /too small to buy any cWBTC/);
});

test("a quote starts a swap only once, and only before it expires", () => {
  const quote: Quote = {
    quoteId: "q1",
    traderPubkey: "02ab",
    ckbAmount: 10n * UNIT,
    cwbtcAmount: 31n,
    ckbPerBtc: "30969412.53263707",
    expiresAtMs: 1_000,
  };
  assert.equal(quoteProblem(undefined, false, 0), "unknown");
  assert.equal(quoteProblem(quote, true, 0), "used");
  assert.equal(quoteProblem(quote, false, 1_000), "expired");
  assert.equal(quoteProblem(quote, false, 999), undefined);
});
