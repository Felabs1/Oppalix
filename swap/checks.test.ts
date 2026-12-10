// Tests for checks.ts. Run with: npm test
// The fixtures are copied from real parse_invoice output on our Testnet nodes.

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CWBTC,
  type Invoice,
  type InvoiceExpectations,
  checkExpiryOrder,
  checkInvoice,
  checkPreimage,
  encodeScript,
  makerDeadlineMs,
  newSecret,
  outgoingLockLimit,
  sha256Hex,
} from "./checks.ts";

const TRADER = "03c8093c9bae3e7f958db1c64dca8b411de4fff265a4458b48ed0a0b8fee8f9f10";
const MAKER = "02d42789b34aa9d38b63ddb2332eb4e5d1d1e537538961572bf3cdf256521d2686";
// udt_script exactly as parse_invoice returned it for a cWBTC invoice
const REAL_CWBTC_UDT_SCRIPT =
  "0x5900000010000000300000003100000025c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb01240000009a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000";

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
        { udt_script: REAL_CWBTC_UDT_SCRIPT },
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
  maxFinalExpiryDeltaMs: 240n * MIN, // (12 h + 4 h padding) / 2 - 4 h padding, as in run-swap.ts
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

// ------------------------------------------------------------ scripts

test("encodeScript produces the exact bytes parse_invoice returns for cWBTC", () => {
  assert.equal(encodeScript(CWBTC), REAL_CWBTC_UDT_SCRIPT);
});

// ------------------------------------------------------------ invoices

test("the agreed invoice passes", () => {
  assert.deepEqual(checkInvoice(traderInvoice(), makerExpects), []);
});

const badInvoices: [string, () => Invoice, RegExp][] = [
  ["no hash algorithm (Fiber's default ckb_hash)", () => withAttr("hash_algorithm", undefined), /not sha256/],
  ["ckb_hash", () => withAttr("hash_algorithm", "ckb_hash"), /not sha256/],
  ["a different payment hash", () => ({ ...traderInvoice(), data: { ...traderInvoice().data, payment_hash: newSecret().paymentHash } }), /payment hash/],
  ["a different amount", () => ({ ...traderInvoice(), amount: "0x989681" }), /amount/],
  ["no amount", () => ({ ...traderInvoice(), amount: undefined }), /no amount/],
  ["CKB instead of cWBTC", () => withAttr("udt_script", undefined), /expected token/],
  ["another token", () => withAttr("udt_script", REAL_CWBTC_UDT_SCRIPT.replace(/00000000$/, "00000001")), /expected token/],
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
    assert.match(problems[0]!, reason);
  });
}

test("a CKB leg rejects an invoice that asks for a token", () => {
  const problems = checkInvoice(traderInvoice(), { ...makerExpects, asset: null });
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /asks for a token/);
});

test("rejects a final expiry below the minimum", () => {
  const problems = checkInvoice(traderInvoice(), { ...makerExpects, minFinalExpiryDeltaMs: 360n * MIN });
  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /shorter than/);
});

// ------------------------------------------------------------ timing

test("makerDeadlineMs is the earlier of the incoming lock and the maker's invoice expiry", () => {
  assert.equal(makerDeadlineMs({ incomingTlcExpiryMs: NOW + 960n * MIN, makerInvoiceExpiresAtMs: NOW + 900n * MIN }), NOW + 900n * MIN);
  assert.equal(makerDeadlineMs({ incomingTlcExpiryMs: NOW + 600n * MIN, makerInvoiceExpiresAtMs: NOW + 900n * MIN }), NOW + 600n * MIN);
});

test("outgoingLockLimit caps the maker's payment at half its remaining time", () => {
  const final = 160n * MIN; // the trader's invoice; + 4 h padding = 400 min needed
  // Our design: a 16 h deadline gives an 8 h limit
  assert.deepEqual(outgoingLockLimit({ makerDeadlineMs: NOW + 960n * MIN, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }), {
    limitMs: 480n * MIN,
    problems: [],
  });
  // Exactly enough: 800 min left gives a 400 min limit
  assert.deepEqual(outgoingLockLimit({ makerDeadlineMs: NOW + 800n * MIN, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems, []);
  assert.match(outgoingLockLimit({ makerDeadlineMs: NOW + 799n * MIN, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems[0]!, /needs/);
  assert.match(outgoingLockLimit({ makerDeadlineMs: NOW - 1n, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems[0]!, /passed/);
  // A value in seconds instead of milliseconds would look far in the past
  assert.match(outgoingLockLimit({ makerDeadlineMs: NOW / 1000n, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems[0]!, /passed/);
  // A value in microseconds would look far in the future
  assert.match(outgoingLockLimit({ makerDeadlineMs: NOW * 1000n, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems[0]!, /millisecond/);
});

test("checkExpiryOrder: the real outgoing lock must end within half the maker's remaining time", () => {
  const deadline = NOW + 960n * MIN;
  assert.deepEqual(checkExpiryOrder({ makerDeadlineMs: deadline, outgoingTlcExpiryMs: NOW + 400n * MIN, nowMs: NOW }), []);
  assert.deepEqual(checkExpiryOrder({ makerDeadlineMs: deadline, outgoingTlcExpiryMs: NOW + 480n * MIN, nowMs: NOW }), []);
  assert.match(checkExpiryOrder({ makerDeadlineMs: deadline, outgoingTlcExpiryMs: NOW + 481n * MIN, nowMs: NOW })[0]!, /more than half/);
  // What our second run did: outgoing locked 7,360 min against 9,960 min incoming
  assert.match(checkExpiryOrder({ makerDeadlineMs: NOW + 9960n * MIN, outgoingTlcExpiryMs: NOW + 7360n * MIN, nowMs: NOW })[0]!, /more than half/);
  assert.match(checkExpiryOrder({ makerDeadlineMs: NOW - 1n, outgoingTlcExpiryMs: NOW + MIN, nowMs: NOW })[0]!, /passed/);
});
