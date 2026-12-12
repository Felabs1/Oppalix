import assert from "node:assert/strict";
import { test } from "node:test";
import { ckbPerBtcSeries, closesByTime, isRange } from "./history.ts";

// Rows shaped like Binance's kline answer: [openTime, open, high, low, close, volume, closeTime, ...].
const bar = (openTime: number, close: string) => [openTime, "0", "0", "0", close, "0", openTime + 59_999];

test("each bar's close is read by its open time", () => {
  const closes = closesByTime("CKBUSDT", [bar(60_000, "0.00153200"), bar(120_000, "0.00153300")]);
  assert.deepEqual(
    [...closes],
    [
      [60_000, 153_200n],
      [120_000, 153_300n],
    ],
  );
});

test("bars we can't read are rejected", () => {
  assert.throws(() => closesByTime("BTCUSDT", {}), /aren't a list/);
  assert.throws(() => closesByTime("BTCUSDT", [{}]), /isn't a list/);
  assert.throws(() => closesByTime("BTCUSDT", [bar(0, "0.000000001")]), /at most 8 places/);
});

test("the series divides BTC by CKB for bars both have, oldest first", () => {
  const btc = closesByTime("BTCUSDT", [bar(120_000, "47445.14000000"), bar(60_000, "47000.00000000")]);
  const ckb = closesByTime("CKBUSDT", [bar(60_000, "0.00150000"), bar(120_000, "0.00153200"), bar(180_000, "0.1")]);
  assert.deepEqual(ckbPerBtcSeries(btc, ckb), [
    { atMs: 60_000, ckbPerBtc: "31333333.33333333" },
    { atMs: 120_000, ckbPerBtc: "30969412.53263707" },
  ]);
});

test("only the five chart ranges are accepted", () => {
  assert.equal(isRange("24h"), true);
  assert.equal(isRange("2h"), false);
  assert.equal(isRange("toString"), false);
});
