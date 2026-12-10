// Tests for recovery.ts. Run with: npm test

import assert from "node:assert/strict";
import { test } from "node:test";
import { heldTlcDirection, recoveryAction } from "./recovery.ts";

test("heldTlcDirection: a TLC holds funds until its removal is confirmed", () => {
  assert.equal(heldTlcDirection({ Outbound: "Committed" }), "out");
  assert.equal(heldTlcDirection({ Outbound: "RemoteRemoved" }), "out");
  assert.equal(heldTlcDirection({ Inbound: "Committed" }), "in");
  assert.equal(heldTlcDirection({ Inbound: "LocalRemoved" }), "in");
  // What scenario B left in pending_tlcs after the payment failed back
  assert.equal(heldTlcDirection({ Outbound: "RemoveAckConfirmed" }), null);
  assert.equal(heldTlcDirection({ Inbound: "RemoveAckConfirmed" }), null);
  assert.throws(() => heldTlcDirection("Committed"), /unexpected TLC status/);
});

// One row per state the maker can find after a restart:
// [maker invoice, maker payment (null = never sent), cWBTC TLC still pending, expected action]
const RECOVERY_CASES = [
  // the swap finished or never started
  ["Paid", "Success", false, "done"],
  ["Cancelled", null, false, "done"],
  ["Cancelled", "Failed", false, "done"],
  ["Expired", null, false, "done"],
  // scenario A: the trader settled (P revealed), the maker crashed before settling
  ["Received", "Success", false, "settle"],
  // scenario B: the trader paid, the maker crashed before paying out
  ["Received", null, false, "cancel"],
  // the maker crashed before the trader paid
  ["Open", null, false, "cancel"],
  // scenario C: the trader hasn't settled yet, then its node gave the cWBTC back
  ["Received", "Inflight", true, "wait"],
  ["Received", "Created", false, "wait"],
  ["Received", "Failed", false, "cancel"],
  // Failed but a TLC is still in a channel: don't cancel yet
  ["Received", "Failed", true, "wait"],
  // states our swap order should never produce
  ["Cancelled", "Success", false, "alert"],
  ["Cancelled", "Inflight", true, "alert"],
  ["Open", "Inflight", true, "alert"],
  ["Paid", null, false, "alert"],
] as const;

for (const [makerInvoice, makerPayment, outgoingTlcPending, expected] of RECOVERY_CASES) {
  test(`recoveryAction: invoice ${makerInvoice}, payment ${makerPayment ?? "none"}, TLC ${outgoingTlcPending ? "pending" : "gone"} -> ${expected}`, () => {
    assert.equal(recoveryAction({ makerInvoice, makerPayment, outgoingTlcPending }).action, expected);
  });
}
