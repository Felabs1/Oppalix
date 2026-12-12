import assert from "node:assert/strict";
import { test } from "node:test";
import type { Quote } from "../pricing/quote.ts";
import {
  applyEvent,
  type LogEvent,
  type NodeView,
  newLedger,
  nextStep,
  quoteEvent,
  type Swap,
  swapStage,
} from "./lifecycle.ts";

const H = `0x${"ab".repeat(32)}`;
const AT = "2026-12-11T00:00:00.000Z";
const quote: Quote = {
  quoteId: "q1",
  traderPubkey: "02ab",
  side: "buy",
  ckbAmount: 992_807_767n,
  cwbtcAmount: 32n,
  ckbPerBtc: "30714990.2786779",
  expiresAtMs: 30_000,
};

function replay(events: LogEvent[]) {
  const ledger = newLedger();
  for (const event of JSON.parse(JSON.stringify(events)) as unknown[]) applyEvent(ledger, event); // as read from disk
  return ledger;
}

const started: LogEvent = {
  type: "swap_started",
  at: AT,
  paymentHash: H,
  quoteId: "q1",
  traderInvoice: "fibt1t",
  payByMs: 60_000,
};

test("a sell quote keeps its side, and quote lines from before selling replay as buys", () => {
  const sell: Quote = { ...quote, quoteId: "q2", side: "sell" };
  const { side: _side, ...old } = quoteEvent(quote, AT) as LogEvent & { side: string };
  const ledger = replay([quoteEvent(sell, AT), old as LogEvent]);
  assert.equal(ledger.quotes.get("q2")?.side, "sell");
  assert.deepEqual(ledger.quotes.get("q1"), quote);
});

test("the log replays into quotes and swaps, with bigint amounts", () => {
  const ledger = replay([
    quoteEvent(quote, AT),
    started,
    { type: "invoice_created", at: AT, paymentHash: H, makerInvoice: "fibt1m" },
    { type: "paying_out", at: AT, paymentHash: H },
    { type: "finished", at: "later", paymentHash: H, outcome: "completed", reason: "settled" },
  ]);
  assert.deepEqual(ledger.quotes.get("q1"), quote);
  assert.ok(ledger.usedQuoteIds.has("q1"));
  assert.deepEqual(ledger.swaps.get(H), {
    paymentHash: H,
    quoteId: "q1",
    traderInvoice: "fibt1t",
    payByMs: 60_000,
    makerInvoice: "fibt1m",
    payingOut: true,
    outcome: "completed",
    reason: "settled",
    updatedAt: "later",
  });
});

test("a line we don't know, or one for a swap that never started, stops the replay", () => {
  assert.throws(() => replay([{ type: "mystery" } as unknown as LogEvent]), /unknown log line/);
  assert.throws(() => replay([{ type: "paying_out", at: AT, paymentHash: H }]), /never started/);
});

function swapWith(changes: Partial<Swap>): Swap {
  const ledger = replay([started, { type: "invoice_created", at: AT, paymentHash: H, makerInvoice: "fibt1m" }]);
  return { ...(ledger.swaps.get(H) as Swap), ...changes };
}
const view = (
  makerInvoice: NodeView["makerInvoice"],
  makerPayment: NodeView["makerPayment"] = null,
  pending = false,
) => ({
  makerInvoice,
  makerPayment,
  outgoingTlcPending: pending,
});
const INSIDE = 59_999; // before payByMs
const AFTER = 60_000;

test("no invoice on the node: nothing to undo, unless the log says one was made", () => {
  assert.deepEqual(nextStep(swapWith({ makerInvoice: undefined }), view(null), INSIDE), {
    action: "finish",
    outcome: "cancelled",
    reason: "the maker's invoice was never created",
  });
  assert.equal(nextStep(swapWith({}), view(null), INSIDE).action, "finish");
  assert.equal((nextStep(swapWith({}), view(null), INSIDE) as { outcome: string }).outcome, "alert");
});

test("an unpaid invoice waits until the payment window ends, then is cancelled", () => {
  assert.equal(nextStep(swapWith({}), view("Open"), INSIDE).action, "wait");
  assert.equal(nextStep(swapWith({}), view("Open"), AFTER).action, "cancel");
});

test("held CKB is paid out only inside the window, and never twice", () => {
  assert.equal(nextStep(swapWith({}), view("Received"), INSIDE).action, "pay_out");
  assert.equal(nextStep(swapWith({}), view("Received"), AFTER).action, "cancel");
  const twice = nextStep(swapWith({ payingOut: true }), view("Received"), INSIDE);
  assert.deepEqual([twice.action, (twice as { outcome: string }).outcome], ["finish", "alert"]);
});

test("after paying out, the maker's payment decides: wait, settle or cancel", () => {
  const paid = swapWith({ payingOut: true });
  assert.equal(nextStep(paid, view("Received", null, true), AFTER).action, "wait"); // TLC still in the channel
  assert.equal(nextStep(paid, view("Received", "Inflight", true), AFTER).action, "wait");
  assert.equal(nextStep(paid, view("Received", "Success"), AFTER).action, "settle");
  assert.equal(nextStep(paid, view("Received", "Failed"), AFTER).action, "cancel");
});

test("finished swaps are recorded with their outcome", () => {
  assert.deepEqual(nextStep(swapWith({}), view("Paid", "Success"), AFTER), {
    action: "finish",
    outcome: "completed",
    reason: "the maker already settled its invoice",
  });
  const cancelled = nextStep(swapWith({}), view("Cancelled", "Failed"), AFTER);
  assert.equal((cancelled as { outcome: string }).outcome, "cancelled");
  assert.equal(swapStage(swapWith({})), "awaiting_payment");
  assert.equal(swapStage(swapWith({ payingOut: true })), "awaiting_settlement");
  assert.equal(swapStage(swapWith({ outcome: "completed" })), "completed");
});
