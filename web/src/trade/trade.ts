// A browser trade: buying cWBTC with CKB, or selling it back (D28), over the trader's two channels with our
// maker (P1-3). The same steps as the command-line trader (swap/protocol/trade-client.ts; docs/ARCHITECTURE.md,
// "Swap flow"), run on this page's node through fiber-js. One difference (D3): our invoice is an ordinary
// one made with the secret P, so the node reveals P by itself once a payment that meets the invoice arrives.
// https://www.fiber.world/docs/api-reference/payments/invoice and .../payments/payment

import type { QuoteAsk } from "../../../swap/pricing/quote.ts";
import { assertNoProblems, checkInvoice } from "../../../swap/protocol/checks.ts";
import {
  MAKER_FINAL_EXPIRY_MS,
  MINUTE,
  PRIVACY_PADDING_MS,
  TRADER_FINAL_EXPIRY_MS,
  TRADER_INVOICE_EXPIRY_S,
  TRADER_TLC_EXPIRY_LIMIT_MS,
} from "../../../swap/protocol/timing.ts";
import { type Script, TESTNET_CURRENCY } from "../../../swap/units/asset.ts";
import { sameHex } from "../../../swap/units/hex.ts";
import { amountOf, coinScript, legs } from "../../../swap/units/legs.ts";
import { MAKER } from "../fiber/maker.ts";
import { messageOf } from "../message-of.ts";
import { type Payment, type Quote, type Service, type Step, type TradeNode, TradeStopped } from "./trade-types.ts";

type Hex = `0x${string}`;
const hex = (n: bigint): Hex => `0x${n.toString(16)}`;
// asset.ts writes scripts with plain strings; fiber-js wants its hex fields typed as 0x strings.
const typed = (script: Script) => ({ ...script, code_hash: script.code_hash as Hex, args: script.args as Hex });
const WAIT_MS = 60_000;
const POLL_MS = 500;

/** A price for a buy or a sell. Refused unless it comes from the maker built into the app. */
export async function getQuote(node: TradeNode, service: Service, ask: QuoteAsk): Promise<Quote> {
  const { pubkey } = await node.nodeInfo();
  const reply = await service.quote(pubkey, ask);
  if (!sameHex(reply.makerPubkey, MAKER.pubkey)) throw new Error("the quote is from a different maker than this app's");
  const { quoteId, ckbPerBtc, expiresAtMs } = reply;
  const amounts = { ckb: BigInt(reply.ckbAmount), cwbtc: BigInt(reply.cwbtcAmount) };
  return { quoteId, side: ask.side, ...amounts, ckbPerBtc, expiresAtMs };
}

/** Runs the swap for a quote. `onStep` is called after each step. Throws TradeStopped if it can't finish. */
export async function runSwap(node: TradeNode, service: Service, quote: Quote, onStep: (step: Step) => void) {
  const { traderPays: pays, traderGets: gets } = legs(quote.side);
  const amounts = { ckbAmount: quote.ckb, cwbtcAmount: quote.cwbtc };
  const ownScript = coinScript(gets);
  const own = await node.newInvoice({
    amount: hex(amountOf(gets, amounts)),
    currency: TESTNET_CURRENCY,
    description: `Oppalix swap: ${gets} to the trader`,
    payment_preimage: newPreimage(),
    hash_algorithm: "sha256",
    expiry: hex(TRADER_INVOICE_EXPIRY_S),
    final_expiry_delta: hex(TRADER_FINAL_EXPIRY_MS),
    ...(ownScript === null ? {} : { udt_type_script: typed(ownScript) }),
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
        amount: amountOf(pays, amounts),
        asset: coinScript(pays),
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
    failIfFailed(sent, pays);
    onStep("paid");
    // Our invoice turns Paid once the maker's payment arrives, and only then does the node reveal P.
    await waitFor(`the ${gets}`, async () => {
      if ((await node.getInvoice({ payment_hash: paymentHash })).status === "Paid") return true;
      failIfFailed(await node.getPayment({ payment_hash: paymentHash }), pays);
      return false;
    });
    revealed = true;
    onStep("received");
    await waitFor(`the maker to collect the ${pays}`, async () => {
      return (await node.getPayment({ payment_hash: paymentHash })).status === "Success";
    });
    onStep("completed");
  } catch (error) {
    const funds = revealed ? `Your ${gets} arrived.` : await cancelOwn(node, paymentHash, pays);
    throw new TradeStopped(messageOf(error), funds);
  }
}

function newPreimage(): Hex {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `0x${Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

function failIfFailed(payment: Payment, coin: string): void {
  if (payment.status === "Failed")
    throw new Error(`your ${coin} payment failed: ${payment.failed_error ?? "no reason"}`);
}

async function waitFor(what: string, done: () => Promise<boolean>): Promise<void> {
  const deadline = Date.now() + WAIT_MS;
  while (!(await done())) {
    if (Date.now() >= deadline) throw new Error(`gave up waiting for ${what} after ${WAIT_MS / 1000} s`);
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** Without P nobody can finish the swap, so our invoice is cancelled too, as the command-line trader does. */
async function cancelOwn(node: TradeNode, paymentHash: Hex, paid: string): Promise<string> {
  try {
    await node.cancelInvoice({ payment_hash: paymentHash });
    return `Your invoice was cancelled, so the maker can't take your ${paid}. Any ${paid} you sent returns to your channel when the maker cancels its side, or at the payment's time limit at the latest.`;
  } catch (error) {
    return `Your invoice couldn't be cancelled: ${messageOf(error)}`;
  }
}
