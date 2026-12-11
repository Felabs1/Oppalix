// Tests for checks.ts. Run with: npm test
// The fixtures are copied from real parse_invoice output on our Testnet nodes.

import assert from "node:assert/strict";
import { test } from "node:test";
import { CWBTC, encodeScript } from "../units/asset.ts";
import { checkInvoice, type Invoice, type InvoiceExpectations } from "./checks.ts";
import { checkPreimage, newSecret, sha256Hex } from "./secret.ts";
import { MAKER_MAX_TRADER_FINAL_MS } from "./timing.ts";

const TRADER = "03c8093c9bae3e7f958db1c64dca8b411de4fff265a4458b48ed0a0b8fee8f9f10";
const MAKER = "02d42789b34aa9d38b63ddb2332eb4e5d1d1e537538961572bf3cdf256521d2686";

const MIN = 60_000n;
const NOW = 1_796_860_000_000n; // a fixed "now" in milliseconds
const { preimage: P, paymentHash: H } = newSecret();

/** The trader's cWBTC hold invoice: 0.1 cWBTC, 1 h expiry, 160 min final expiry. */
function traderInvoice(): Invoice {
  return {
    currency: "Fibt",
    amount: "0x989680",
    data: {
      timestamp: `0x${NOW.toString(16)}`,
      payment_hash: H,
      attrs: [
        { description: "swap" },
        { expiry_time: "0xe10" },
        { final_htlc_minimum_expiry_delta: "0x927c00" },
        { udt_script: encodeScript(CWBTC) }, // asset.test.ts checks this against real bytes
        { hash_algorithm: "sha256" },
        { payee_public_key: TRADER },
      ],
    },
  };
}

/** What the maker expects before paying the trader's invoice. */
const makerExpects: InvoiceExpectations = {
  amount: 10_000_000n,
  asset: CWBTC,
  paymentHash: H,
  payee: TRADER,
  maxFinalExpiryDeltaMs: MAKER_MAX_TRADER_FINAL_MS, // 180 min
  minRemainingMs: 10n * MIN,
  nowMs: NOW,
};

/** Returns a copy of the trader's invoice with one attribute replaced (or removed with undefined). */
function withAttr(key: string, value: unknown): Invoice {
  const inv = traderInvoice();
  inv.data.attrs = inv.data.attrs.filter((a) => !(key in a));
  if (value !== undefined) inv.data.attrs.push({ [key]: value });
  return inv;
}

// ------------------------------------------------------------ secrets

test("sha256Hex matches a known SHA-256 test vector", () => {
  // SHA-256 of 32 zero bytes
  assert.equal(sha256Hex(`0x${"00".repeat(32)}`), "0x66687aadf862bd776c8fc18b8e9f8e20089714856ee233b3902a591d0d5f2925");
});

test("newSecret returns a 32-byte preimage and its SHA-256 hash", () => {
  assert.match(P, /^0x[0-9a-f]{64}$/);
  assert.equal(H, sha256Hex(P));
  assert.notEqual(newSecret().preimage, P, "two secrets should differ");
});

test("checkPreimage accepts the right secret and rejects others", () => {
  assert.deepEqual(checkPreimage(P, H), []);
  assert.equal(checkPreimage(newSecret().preimage, H).length, 1);
  assert.equal(checkPreimage(null, H).length, 1);
  assert.equal(checkPreimage("0x1234", H).length, 1);
});

// ------------------------------------------------------------ invoices

test("the agreed invoice passes", () => {
  assert.deepEqual(checkInvoice(traderInvoice(), makerExpects), []);
});

const badInvoices: [string, () => Invoice, RegExp][] = [
  ["no hash algorithm (Fiber's default ckb_hash)", () => withAttr("hash_algorithm", undefined), /not sha256/],
  ["ckb_hash", () => withAttr("hash_algorithm", "ckb_hash"), /not sha256/],
  [
    "a different payment hash",
    () => ({ ...traderInvoice(), data: { ...traderInvoice().data, payment_hash: newSecret().paymentHash } }),
    /payment hash/,
  ],
  ["a different amount", () => ({ ...traderInvoice(), amount: "0x989681" }), /amount/],
  ["no amount", () => ({ ...traderInvoice(), amount: undefined }), /no amount/],
  ["CKB instead of cWBTC", () => withAttr("udt_script", undefined), /expected token/],
  [
    "another token",
    () => withAttr("udt_script", encodeScript(CWBTC).replace(/00000000$/, "00000001")),
    /expected token/,
  ],
  ["another payee", () => withAttr("payee_public_key", MAKER), /payable/],
  ["a final expiry over the limit", () => withAttr("final_htlc_minimum_expiry_delta", "0xe4e1c1"), /longer than/],
  ["no final expiry (treated as 24 h)", () => withAttr("final_htlc_minimum_expiry_delta", undefined), /longer than/],
  ["no expiry time", () => withAttr("expiry_time", undefined), /no expiry/],
  ["an invoice that's about to expire", () => withAttr("expiry_time", "0x12c"), /expires in/],
  ["Mainnet currency", () => ({ ...traderInvoice(), currency: "Fibb" }), /currency/],
];

for (const [name, make, reason] of badInvoices) {
  test(`rejects an invoice with ${name}`, () => {
    const problems = checkInvoice(make(), makerExpects);
    assert.equal(problems.length, 1, `expected exactly one problem, got: ${JSON.stringify(problems)}`);
    assert.match(problems[0] ?? "", reason);
  });
}

test("a CKB leg rejects an invoice that asks for a token", () => {
  const problems = checkInvoice(traderInvoice(), { ...makerExpects, asset: null });
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /asks for a token/);
});

test("rejects a final expiry below the minimum", () => {
  const problems = checkInvoice(traderInvoice(), { ...makerExpects, minFinalExpiryDeltaMs: 360n * MIN });
  assert.equal(problems.length, 1);
  assert.match(problems[0] ?? "", /shorter than/);
});
