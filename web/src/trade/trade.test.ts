import assert from "node:assert/strict";
import { test } from "node:test";
import type { Invoice } from "../../../swap/protocol/checks.ts";
import { MAKER_FINAL_EXPIRY_MS, MAKER_INVOICE_EXPIRY_S } from "../../../swap/protocol/timing.ts";
import { CWBTC, encodeScript } from "../../../swap/units/asset.ts";
import { MAKER } from "../fiber/maker.ts";
import { getQuote, runSwap } from "./trade.ts";
import { type Quote, type Service, type Step, type TradeNode, TradeStopped } from "./trade-types.ts";

const H = `0x${"ab".repeat(32)}` as const;
const QUOTE: Quote = {
  quoteId: "q1",
  side: "buy",
  ckb: 1_000_000_000n,
  cwbtc: 500n,
  ckbPerBtc: "20000000",
  expiresAtMs: 0,
};
const SELL: Quote = { ...QUOTE, side: "sell" };

/** The maker's invoice as parse_invoice shows it: CKB by default, or cWBTC with its token script. */
function makerInvoice(amount = QUOTE.ckb, token = false): Invoice {
  return {
    currency: "Fibt",
    amount: `0x${amount.toString(16)}`,
    data: {
      timestamp: `0x${Date.now().toString(16)}`,
      payment_hash: H,
      attrs: [
        { expiry_time: `0x${MAKER_INVOICE_EXPIRY_S.toString(16)}` },
        { final_htlc_minimum_expiry_delta: `0x${MAKER_FINAL_EXPIRY_MS.toString(16)}` },
        { hash_algorithm: "sha256" },
        { payee_public_key: MAKER.pubkey },
        ...(token ? [{ udt_script: encodeScript(CWBTC) }] : []),
      ],
    },
  };
}

/** A stand-in node that records its calls and our invoice. The maker's payment arrives and it settles at once. */
function fakeNode(invoice = makerInvoice(), payment = "Success") {
  const calls: string[] = [];
  const own: { params?: Parameters<TradeNode["newInvoice"]>[0] } = {};
  const node: TradeNode = {
    nodeInfo: async () => ({ pubkey: "02trader" }),
    newInvoice: async (params) => {
      own.params = params;
      calls.push("newInvoice");
      return { invoice_address: "fibt1own", invoice: { data: { payment_hash: H } } };
    },
    parseInvoice: async () => ({ invoice }),
    sendPayment: async () => {
      calls.push("sendPayment");
      return { status: "Inflight" };
    },
    getInvoice: async () => ({ status: "Paid" }),
    getPayment: async () => ({ status: payment }),
    cancelInvoice: async () => calls.push("cancelInvoice"),
  };
  return { node, calls, own };
}

function fakeService(paymentHash: string = H, makerPubkey = MAKER.pubkey): Service {
  return {
    quote: async () => ({
      quoteId: "q1",
      ckbAmount: "1000000000",
      cwbtcAmount: "500",
      ckbPerBtc: "1",
      expiresAtMs: 0,
      makerPubkey,
    }),
    start: async () => ({ paymentHash, makerInvoice: "fibt1maker", payByMs: 0 }),
  };
}

async function stopped(run: Promise<void>): Promise<TradeStopped> {
  try {
    await run;
  } catch (error) {
    if (error instanceof TradeStopped) return error;
    throw error;
  }
  throw new Error("the swap didn't stop");
}

test("a quote from the maker built into the app", async () => {
  const quote = await getQuote(fakeNode().node, fakeService(), { side: "buy", maxCkb: 1_000_000_000n });
  assert.equal(quote.ckb, 1_000_000_000n);
  assert.equal(quote.cwbtc, 500n);
});

test("a quote from another maker is refused", async () => {
  await assert.rejects(
    getQuote(fakeNode().node, fakeService(H, `03${"11".repeat(32)}`), { side: "buy", maxCkb: 1n }),
    /different maker/,
  );
});

test("all steps, in order", async () => {
  const { node, calls } = fakeNode();
  const steps: Step[] = [];
  await runSwap(node, fakeService(), QUOTE, (step) => steps.push(step));
  assert.deepEqual(steps, ["invoiced", "started", "paid", "received", "completed"]);
  assert.deepEqual(calls, ["newInvoice", "sendPayment"]);
});

test("a swap started with another hash: nothing paid, our invoice cancelled", async () => {
  const { node, calls } = fakeNode();
  const error = await stopped(runSwap(node, fakeService(`0x${"cd".repeat(32)}`), QUOTE, () => undefined));
  assert.match(error.message, /another hash/);
  assert.deepEqual(calls, ["newInvoice", "cancelInvoice"]);
});

test("a maker invoice for another amount: never paid, our invoice cancelled", async () => {
  const { node, calls } = fakeNode(makerInvoice(QUOTE.ckb + 1n));
  const error = await stopped(runSwap(node, fakeService(), QUOTE, () => undefined));
  assert.match(error.message, /amount/);
  assert.deepEqual(calls, ["newInvoice", "cancelInvoice"]);
});

test("our CKB payment fails before the cWBTC arrives: our invoice cancelled", async () => {
  const { node, calls } = fakeNode(makerInvoice(), "Failed");
  node.getInvoice = async () => ({ status: "Open" });
  const error = await stopped(runSwap(node, fakeService(), QUOTE, () => undefined));
  assert.match(error.message, /payment failed/);
  assert.deepEqual(calls, ["newInvoice", "sendPayment", "cancelInvoice"]);
});

test("a sell: our invoice asks for the CKB, and we pay the maker's cWBTC invoice", async () => {
  const { node, calls, own } = fakeNode(makerInvoice(SELL.cwbtc, true));
  const steps: Step[] = [];
  await runSwap(node, fakeService(), SELL, (step) => steps.push(step));
  assert.deepEqual(steps, ["invoiced", "started", "paid", "received", "completed"]);
  assert.deepEqual(calls, ["newInvoice", "sendPayment"]);
  assert.equal(own.params?.amount, `0x${SELL.ckb.toString(16)}`);
  assert.equal(own.params?.udt_type_script, undefined);
});

test("a sell where the maker's invoice asks for CKB instead of cWBTC: never paid, our invoice cancelled", async () => {
  const { node, calls } = fakeNode(makerInvoice(SELL.cwbtc));
  const error = await stopped(runSwap(node, fakeService(), SELL, () => undefined));
  assert.match(error.message, /expected token/);
  assert.match(error.funds, /can't take your cWBTC/);
  assert.deepEqual(calls, ["newInvoice", "cancelInvoice"]);
});
