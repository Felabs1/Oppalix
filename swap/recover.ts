// P0-4: the maker's routine for a swap whose process stopped part-way
// (a crash, a restart, or STOP_AFTER in run-swap.ts).
//
// Usage: npm run recover -- <payment hash H> [--watch]
// Run it only when no swap process is still working on H.
//
// It reads three things from the maker's node, asks recoveryAction
// (recovery.ts) what to do, and does it:
// - settle: the maker's cWBTC payment succeeded, so its node learned P from the
//   trader; check sha256(P) = H, then settle the maker's CKB invoice.
// - cancel: the maker never paid out, or its payment failed; cancel the maker's
//   invoice so the held CKB goes back to the trader now.
// - wait: the maker's payment is still in flight; the trader may still settle.
//   With --watch, check again every 30 s until there's something to do.
// - done / alert: nothing to do, or a state that needs a person.
// It never prints P.

import { listChannels } from "./channels.ts";
import { cancelInvoice, describePayment, getInvoiceStatus, getPayment, maker, readHashArgs, sleep } from "./fiber.ts";
import { settleWithLearnedSecret } from "./maker.ts";
import { heldTlcDirection, type InvoiceStatus, recoveryAction } from "./recovery.ts";

const { paymentHash, watch } = readHashArgs("recover");
const POLL_MS = 30_000;

function log(text: string): void {
  console.log(`[${new Date().toISOString()}] ${text}`);
}

async function makerInvoiceStatus(): Promise<InvoiceStatus> {
  const status = await getInvoiceStatus(maker, paymentHash);
  if (status === null) throw new Error("the maker has no invoice with this payment hash");
  return status;
}

/** Whether one of the maker's channels still holds an outbound TLC with this hash. */
async function outgoingTlcPending(): Promise<boolean> {
  const channels = await listChannels(maker);
  return channels.some((channel) =>
    channel.pending_tlcs.some((tlc) => tlc.payment_hash === paymentHash && heldTlcDirection(tlc.status) === "out"),
  );
}

let lastState = "";
for (;;) {
  const invoice = await makerInvoiceStatus();
  const payment = await getPayment(maker, paymentHash);
  const pending = await outgoingTlcPending();
  const { action, reason } = recoveryAction({
    makerInvoice: invoice,
    makerPayment: payment?.status ?? null,
    outgoingTlcPending: pending,
  });

  const state = `maker's invoice ${invoice} | maker's payment ${describePayment(payment)} | outgoing TLC ${pending ? "pending" : "none"} -> ${action}: ${reason}`;
  if (state !== lastState) log(state);
  lastState = state;

  if (action === "settle") {
    await settleWithLearnedSecret(paymentHash);
    log("checked sha256(P) = H and settled: the maker's invoice is Paid, the CKB is the maker's");
    break;
  }
  if (action === "cancel") {
    await cancelInvoice(maker, paymentHash);
    log("cancelled the maker's invoice: any held CKB goes back to the trader");
    break;
  }
  if (action === "done") break;
  if (action === "alert") {
    log("ALERT: this state needs a person to look at it");
    process.exit(1);
  }
  // action === "wait"
  if (!watch) {
    log("nothing to do yet; run again later, or add --watch");
    break;
  }
  await sleep(POLL_MS);
}
