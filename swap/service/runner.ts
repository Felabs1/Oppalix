// Runs each swap to the end on the maker's node (P0-6). Every 250 ms it reads
// the node, asks lifecycle.ts's nextStep what to do, and does it. Nothing is
// decided from memory, so after an error the loop just reads the node again,
// and after a restart the same loop carries on (service.ts starts it).

import { hasOutgoingTlc } from "../fiber/channels.ts";
import { cancelInvoice, getInvoiceStatus, getPayment, maker, sleep } from "../fiber/fiber.ts";
import { RpcError } from "../fiber/rpc.ts";
import { settleWithLearnedSecret } from "../maker/maker.ts";
import { planPayout, sendPayout } from "../maker/payout.ts";
import { errorMessage } from "../units/format.ts";
import { ledger, record } from "./journal.ts";
import { nextStep, type Outcome, type Swap } from "./lifecycle.ts";

const POLL_MS = 250;
const RETRY_MS = 5_000; // after an error, such as the node not answering

const running = new Set<string>(); // one loop per swap, so two never act on the same hash
const lastErrors = new Map<string, string>();

const now = (): string => new Date().toISOString();

/** The error the swap's loop last hit, if it's still retrying. */
export function lastError(paymentHash: string): string | undefined {
  return lastErrors.get(paymentHash);
}

/** Starts the loop for one swap, unless it's already running. */
export function drive(paymentHash: string): void {
  if (running.has(paymentHash)) return;
  running.add(paymentHash);
  void runSwap(paymentHash).finally(() => running.delete(paymentHash));
}

async function runSwap(paymentHash: string): Promise<void> {
  for (;;) {
    const swap = ledger.swaps.get(paymentHash);
    if (swap === undefined || swap.outcome !== undefined) return;
    try {
      await advance(swap);
      lastErrors.delete(paymentHash);
    } catch (err) {
      lastErrors.set(paymentHash, errorMessage(err));
      console.error(`[${now()}] ${paymentHash}: ${errorMessage(err)}; trying again in ${RETRY_MS / 1000} s`);
      await sleep(RETRY_MS);
    }
  }
}

async function advance(swap: Swap): Promise<void> {
  const hash = swap.paymentHash;
  const view = {
    makerInvoice: await getInvoiceStatus(maker, hash),
    makerPayment: (await getPayment(maker, hash))?.status ?? null,
    outgoingTlcPending: await hasOutgoingTlc(maker, hash),
  };
  const step = nextStep(swap, view, Date.now());
  if (step.action === "wait") return sleep(POLL_MS);
  if (step.action === "finish") return finish(hash, step.outcome, step.reason);
  if (step.action === "cancel") return cancel(hash, step.reason);
  if (step.action === "settle") {
    await settleWithLearnedSecret(hash);
    return finish(hash, "completed", "settled with the secret the trader revealed");
  }
  return payOut(swap);
}

/** Step 6. "paying_out" is logged only once the time checks pass, and right before the payment is sent. */
async function payOut(swap: Swap): Promise<void> {
  const quote = ledger.quotes.get(swap.quoteId);
  if (quote === undefined) throw new Error("the swap's quote is missing from the log");
  const target = {
    paymentHash: swap.paymentHash,
    traderInvoice: swap.traderInvoice,
    traderPubkey: quote.traderPubkey,
    side: quote.side,
  };
  const plan = await planPayout(target);
  if (plan.problems.length > 0)
    return cancel(swap.paymentHash, `not enough time to pay out: ${plan.problems.join("; ")}`);

  record({ type: "paying_out", at: now(), paymentHash: swap.paymentHash });
  try {
    const sent = await sendPayout(target, plan);
    // The payment can't be taken back, so keep going: settling is still the maker's best move.
    if (sent.problems.length > 0) console.error(`[${now()}] ALERT ${swap.paymentHash}: ${sent.problems.join("; ")}`);
  } catch (err) {
    // The node answered send_payment with an error (code set) and holds no payment or TLC for
    // this hash, so nothing was sent and cancelling is safe. Anything else: read the node again.
    const refused = err instanceof RpcError && err.method === "send_payment" && err.code !== undefined;
    if (
      refused &&
      (await getPayment(maker, swap.paymentHash)) === null &&
      !(await hasOutgoingTlc(maker, swap.paymentHash))
    )
      return cancel(swap.paymentHash, `the maker's node refused the payout: ${errorMessage(err)}`);
    throw err;
  }
}

async function cancel(paymentHash: string, reason: string): Promise<void> {
  await cancelInvoice(maker, paymentHash); // waits until Cancelled; any held CKB goes back to the trader
  finish(paymentHash, "cancelled", reason);
}

function finish(paymentHash: string, outcome: Outcome, reason: string): void {
  record({ type: "finished", at: now(), paymentHash, outcome, reason });
  if (outcome === "alert") console.error(`[${now()}] ALERT ${paymentHash}: ${reason}`);
}
