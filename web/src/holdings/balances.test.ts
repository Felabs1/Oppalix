import assert from "node:assert/strict";
import { test } from "node:test";
import type { Channel } from "@nervosnetwork/fiber-js";
import { channelHoldings, totalWorth, walletHoldings, worth } from "./balances.ts";

const prices = { ckbPerBtc: 37_745_000, btcUsd: 48_000, ckbUsd: 0.00125 };
const channel = (localBalance: string) => ({ local_balance: localBalance }) as unknown as Channel;

test("with no open channels, the channel group shows zero cWBTC and zero CKB", () => {
  assert.deepEqual(channelHoldings({}), [
    { coin: "cWBTC", units: 0n },
    { coin: "CKB", units: 0n },
  ]);
});

test("the channel group shows your side of each channel", () => {
  const holdings = channelHoldings({ ckb: channel("0x174876e800"), cwbtc: channel("0x96") });
  assert.deepEqual(
    holdings.map((holding) => holding.units),
    [150n, 100_000_000_000n],
  );
});

test("the wallet group's CKB lines add up to all the CKB in the wallet", () => {
  // Felix's JoyID lock, 2026-12-12 (as in wallet-capacity.test.ts).
  const wallet = {
    balance: 1_790_668_967_529n,
    cwbtc: { units: 150n, ckb: 36_999_998_446n },
    capacity: 18_048_268_965_975n,
  };
  const holdings = walletHoldings(wallet);
  const ckb = holdings.filter((holding) => holding.coin === "CKB").reduce((sum, holding) => sum + holding.units, 0n);
  assert.equal(ckb, wallet.capacity);
  assert.deepEqual(
    holdings.map((holding) => holding.where),
    [undefined, undefined, "held with your cWBTC", "held in your DOBs and other cells"],
  );
});

test("worth uses the BTC price for cWBTC and the CKB price for CKB", () => {
  assert.equal(worth({ coin: "cWBTC", units: 50_000_000n }, prices), 24_000);
  assert.equal(worth({ coin: "CKB", units: 1_000_000_000_000n }, prices), 12.5);
  assert.equal(
    totalWorth(
      [
        { coin: "cWBTC", units: 50_000_000n },
        { coin: "CKB", units: 1_000_000_000_000n },
      ],
      prices,
    ),
    24_012.5,
  );
});
