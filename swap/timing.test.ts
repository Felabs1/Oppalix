// Tests for timing.ts. Run with: npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkExpiryOrder,
  MAKER_MAX_TRADER_FINAL_MS,
  MINUTE as MIN,
  makerDeadlineMs,
  outgoingLockLimit,
} from "./timing.ts";

const NOW = 1_796_860_000_000n; // a fixed "now" in milliseconds

test("our settings: the maker accepts a trader final expiry of at most 180 min", () => {
  assert.equal(MAKER_MAX_TRADER_FINAL_MS, 180n * MIN);
});

test("makerDeadlineMs is the earlier of (incoming lock - 3 h) and the maker's invoice expiry", () => {
  // Our design: a 17 h incoming lock and a 17 h invoice give a 14 h deadline
  assert.equal(
    makerDeadlineMs({ incomingTlcExpiryMs: NOW + 1020n * MIN, makerInvoiceExpiresAtMs: NOW + 1020n * MIN }),
    NOW + 840n * MIN,
  );
  // An invoice that expires sooner wins
  assert.equal(
    makerDeadlineMs({ incomingTlcExpiryMs: NOW + 1020n * MIN, makerInvoiceExpiresAtMs: NOW + 600n * MIN }),
    NOW + 600n * MIN,
  );
  // The P0-3 numbers: a 16 h lock gives 13 h, too little for a 400 min payment (see below)
  assert.equal(
    makerDeadlineMs({ incomingTlcExpiryMs: NOW + 960n * MIN, makerInvoiceExpiresAtMs: NOW + 960n * MIN }),
    NOW + 780n * MIN,
  );
});

test("outgoingLockLimit caps the maker's payment at half its remaining time", () => {
  const final = 160n * MIN; // the trader's invoice; + 4 h padding = 400 min needed
  // Our design: a 14 h deadline gives a 7 h limit
  assert.deepEqual(
    outgoingLockLimit({ makerDeadlineMs: NOW + 840n * MIN, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }),
    {
      limitMs: 420n * MIN,
      problems: [],
    },
  );
  // The P0-3 numbers, corrected: 780 min left gives 390 min, under the 400 needed
  assert.match(
    outgoingLockLimit({ makerDeadlineMs: NOW + 780n * MIN, outgoingFinalExpiryDeltaMs: final, nowMs: NOW })
      .problems[0] ?? "",
    /needs/,
  );
  // Exactly enough: 800 min left gives a 400 min limit
  assert.deepEqual(
    outgoingLockLimit({ makerDeadlineMs: NOW + 800n * MIN, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems,
    [],
  );
  assert.match(
    outgoingLockLimit({ makerDeadlineMs: NOW + 799n * MIN, outgoingFinalExpiryDeltaMs: final, nowMs: NOW })
      .problems[0] ?? "",
    /needs/,
  );
  assert.match(
    outgoingLockLimit({ makerDeadlineMs: NOW - 1n, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems[0] ?? "",
    /passed/,
  );
  // A value in seconds instead of milliseconds would look far in the past
  assert.match(
    outgoingLockLimit({ makerDeadlineMs: NOW / 1000n, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems[0] ??
      "",
    /passed/,
  );
  // A value in microseconds would look far in the future
  assert.match(
    outgoingLockLimit({ makerDeadlineMs: NOW * 1000n, outgoingFinalExpiryDeltaMs: final, nowMs: NOW }).problems[0] ??
      "",
    /millisecond/,
  );
});

test("checkExpiryOrder: the real outgoing lock must end within half the maker's remaining time", () => {
  const deadline = NOW + 840n * MIN;
  assert.deepEqual(
    checkExpiryOrder({ makerDeadlineMs: deadline, outgoingTlcExpiryMs: NOW + 400n * MIN, nowMs: NOW }),
    [],
  );
  assert.deepEqual(
    checkExpiryOrder({ makerDeadlineMs: deadline, outgoingTlcExpiryMs: NOW + 420n * MIN, nowMs: NOW }),
    [],
  );
  assert.match(
    checkExpiryOrder({ makerDeadlineMs: deadline, outgoingTlcExpiryMs: NOW + 421n * MIN, nowMs: NOW })[0] ?? "",
    /more than half/,
  );
  // What our second run did: outgoing locked 7,360 min against 9,960 min incoming
  assert.match(
    checkExpiryOrder({ makerDeadlineMs: NOW + 9960n * MIN, outgoingTlcExpiryMs: NOW + 7360n * MIN, nowMs: NOW })[0] ??
      "",
    /more than half/,
  );
  assert.match(
    checkExpiryOrder({ makerDeadlineMs: NOW - 1n, outgoingTlcExpiryMs: NOW + MIN, nowMs: NOW })[0] ?? "",
    /passed/,
  );
});
