// A browser trade: buying cWBTC with CKB over the trader's two channels with our maker (P1-3). The same
// steps as the command-line trader (swap/protocol/trade-client.ts; ARCHITECTURE.md, "Swap flow"), run on
// this page's node through fiber-js. One difference (D3): the cWBTC invoice is an ordinary one made with
// the secret P, so the node reveals P by itself once a payment that meets the invoice arrives.
// https://www.fiber.world/docs/api-reference/payments/invoice and .../payments/payment
import { assertNoProblems, checkInvoice } from "../../../swap/protocol/checks.ts";
import {
  MAKER_FINAL_EXPIRY_MS,
  MINUTE,
  PRIVACY_PADDING_MS,
  TRADER_FINAL_EXPIRY_MS,
  TRADER_INVOICE_EXPIRY_S,
  TRADER_TLC_EXPIRY_LIMIT_MS,
} from "../../../swap/protocol/timing.ts";
import { CWBTC, TESTNET_CURRENCY } from "../../../swap/units/asset.ts";
import { sameHex } from "../../../swap/units/hex.ts";
import { MAKER } from "../fiber/maker.ts";
import { messageOf } from "../message-of.ts";
import { type Payment, type Quote, type Service, type Step, type TradeNode, TradeStopped } from "./trade-types.ts";

type Hex = `0x${string}`;
const hex = (n: bigint): Hex => `0x${n.toString(16)}`;
// asset.ts writes scripts with plain strings; fiber-js wants its hex fields typed as 0x strings.
const CWBTC_SCRIPT = { code_hash: CWBTC.code_hash as Hex, hash_type: CWBTC.hash_type, args: CWBTC.args as Hex };
const WAIT_MS = 60_000;
const POLL_MS = 500;

/** A price for spending up to `maxCkb` shannons. Refused unless it comes from the maker built into the app. */
export async function getQuote(node: TradeNode, service: Service, maxCkb: bigint): Promise<Quote> {
  const { pubkey } = await node.nodeInfo();
  const reply = await service.quote(pubkey, maxCkb);
  if (!sameHex(reply.makerPubkey, MAKER.pubkey)) throw new Error("the quote is from a different maker than this app's");
  const { quoteId, ckbPerBtc, expiresAtMs } = reply;
  return { quoteId, ckb: BigInt(reply.ckbAmount), cwbtc: BigInt(reply.cwbtcAmount), ckbPerBtc, expiresAtMs };
}

/** Runs the swap for a quote. `onStep` is called after each step. Throws TradeStopped if it can't finish. */
export async function runSwap(node: TradeNode, service: Service, quote: Quote, onStep: (step: Step) => void) {
  const own = await node.newInvoice({
    amount: hex(quote.cwbtc),
    currency: TESTNET_CURRENCY,
    description: "Oppalix swap: cWBTC to the trader",
    payment_preimage: newPreimage(),
    hash_algorithm: "sha256",
    expiry: hex(TRADER_INVOICE_EXPIRY_S),
    final_expiry_delta: hex(TRADER_FINAL_EXPIRY_MS),
    udt_type_script: CWBTC_SCRIPT,
  });
  const paymentHash = own.invoice.data.payment_hash;
  onStep("invoiced");
  let revealed = false;
  try {
    const swap = await service.start(quote.quoteId, own.invoice_address);
    if (!sameHex(swap.paymentHash, paymentHash)) throw new Error("the service started a swap with another hash");
    onStep("started");
    const { invoice } = await node.parseInvoice({ invoice: swap.makerInvoice });
    assertNoProblems(
      "The check of the maker's invoice",
      checkInvoice(invoice, {
        amount: quote.ckb,
        asset: null,
        paymentHash,
        payee: MAKER.pubkey,
        // Our lock is this final expiry plus the 4 h padding, capped by tlc_expiry_limit (D13).
        maxFinalExpiryDeltaMs: TRADER_TLC_EXPIRY_LIMIT_MS - PRIVACY_PADDING_MS,
        minRemainingMs: 30n * MINUTE,
        nowMs: BigInt(Date.now()),
      }),
    );
    const sent = await node.sendPayment({
      invoice: swap.makerInvoice,
      final_tlc_expiry_delta: hex(MAKER_FINAL_EXPIRY_MS),
      tlc_expiry_limit: hex(TRADER_TLC_EXPIRY_LIMIT_MS),
    });
    failIfFailed(sent);
    onStep("paid");
    // Our invoice turns Paid once the cWBTC arrives, and only then does the node reveal P.
    await waitFor("the cWBTC", async () => {
      if ((await node.getInvoice({ payment_hash: paymentHash })).status === "Paid") return true;
      failIfFailed(await node.getPayment({ payment_hash: paymentHash }));
      return false;
    });
    revealed = true;
    onStep("received");
    await waitFor("the maker to collect the CKB", async () => {
      return (await node.getPayment({ payment_hash: paymentHash })).status === "Success";
    });
    onStep("completed");
  } catch (error) {
    const funds = revealed ? "Your cWBTC arrived." : await cancelOwn(node, paymentHash);
    throw new TradeStopped(messageOf(error), funds);
  }
}

function newPreimage(): Hex {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function failIfFailed(payment: Payment): void {
  if (payment.status === "Failed") throw new Error(`your CKB payment failed: ${payment.failed_error ?? "no reason"}`);
}

async function waitFor(what: string, done: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!(await done())) {
    if (Date.now() >= deadline) throw new Error(`gave up waiting for ${what} after ${WAIT_MS / 1000} s`);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** Without P nobody can finish the swap, so our invoice is cancelled too, as the command-line trader does. */
async function cancelOwn(node: TradeNode, paymentHash: Hex): Promise<string> {
  try {
    await node.cancelInvoice({ payment_hash: paymentHash });
    return "Your cWBTC invoice was cancelled, so the maker can't take your CKB. Any CKB you sent returns to your channel when the maker cancels its side, or at the payment's time limit at the latest.";
  } catch (error) {
    return `Your cWBTC invoice couldn't be cancelled: ${messageOf(error)}`;
  }
}
