// What the swap scripts ask our two Fiber nodes (fnn v0.10.1) about invoices
// and payments, and the shapes of the answers. Methods and fields follow
// https://www.fiber.world/docs/api-reference ; channels are in channels.ts.

import type { Invoice } from "../protocol/checks.ts";
import type { InvoiceStatus, PaymentStatus } from "../protocol/recovery.ts";
import { FiberNode, RpcError } from "./rpc.ts";

export const maker = new FiberNode("maker", process.env.MAKER_RPC ?? "http://127.0.0.1:8227");
export const trader = new FiberNode("trader", process.env.TRADER_RPC ?? "http://127.0.0.1:8237");

// ------------------------------------------------------------ result shapes

export type Payment = {
  status: PaymentStatus;
  payment_preimage?: string | null;
  failed_error?: string | null;
  fee: string;
};

export type InvoiceResult = { invoice_address: string; invoice: Invoice };

// ------------------------------------------------------------ queries

export async function nodePubkey(node: FiberNode): Promise<string> {
  return (await node.call<{ pubkey: string }>("node_info")).pubkey;
}

/** Decodes an invoice address, as the node reads it. */
export async function parseInvoice(node: FiberNode, address: string): Promise<Invoice> {
  return (await node.call<{ invoice: Invoice }>("parse_invoice", { invoice: address })).invoice;
}

/** The node's own invoice for this hash, with its status, or null if it has none. */
export async function getInvoice(
  node: FiberNode,
  paymentHash: string,
): Promise<(InvoiceResult & { status: InvoiceStatus }) | null> {
  try {
    return await node.call<InvoiceResult & { status: InvoiceStatus }>("get_invoice", { payment_hash: paymentHash });
  } catch (err) {
    if (err instanceof RpcError && err.message.includes("invoice not found")) return null;
    throw err;
  }
}

/** The status of the node's invoice for this hash, or null if it has none. */
export async function getInvoiceStatus(node: FiberNode, paymentHash: string): Promise<InvoiceStatus | null> {
  return (await getInvoice(node, paymentHash))?.status ?? null;
}

/** The node's payment for this hash, or null if it never paid it. */
export async function getPayment(node: FiberNode, paymentHash: string): Promise<Payment | null> {
  try {
    return await node.call<Payment>("get_payment", { payment_hash: paymentHash });
  } catch (err) {
    if (err instanceof RpcError && err.message.includes("Payment session not found")) return null;
    throw err;
  }
}

/** "Inflight", "Failed (InvoiceCancelled)", or "none" for a hash the node never paid. */
export function describePayment(payment: Payment | null): string {
  if (payment === null) return "none";
  return payment.failed_error ? `${payment.status} (${payment.failed_error})` : payment.status;
}

// ------------------------------------------------------------ actions and waits

/** Settles the node's hold invoice with the secret P, then waits until it's Paid. */
export async function settleInvoice(node: FiberNode, paymentHash: string, preimage: string): Promise<void> {
  await node.call("settle_invoice", { payment_hash: paymentHash, payment_preimage: preimage });
  await waitForInvoiceStatus(node, paymentHash, "Paid");
}

/** Cancels the node's invoice, then waits until it's Cancelled. A held payment goes back to its sender (docs: Hold Invoice). */
export async function cancelInvoice(node: FiberNode, paymentHash: string): Promise<void> {
  await node.call("cancel_invoice", { payment_hash: paymentHash });
  await waitForInvoiceStatus(node, paymentHash, "Cancelled");
}

export function waitForInvoiceStatus(node: FiberNode, paymentHash: string, status: InvoiceStatus): Promise<true> {
  return waitFor(`${node.name}'s invoice to become ${status}`, async () =>
    (await getInvoiceStatus(node, paymentHash)) === status ? true : undefined,
  );
}

/** Waits until the receiver holds the payer's payment (invoice Received); fails fast if the payment fails. */
export function waitForReceived(receiver: FiberNode, payer: FiberNode, paymentHash: string): Promise<true> {
  return waitFor(`${receiver.name}'s invoice to become Received`, async () => {
    const status = await getInvoiceStatus(receiver, paymentHash);
    if (status === "Received") return true;
    if (status === "Cancelled" || status === "Expired") throw new Error(`${receiver.name}'s invoice is ${status}`);
    const sent = await getPayment(payer, paymentHash);
    if (sent?.status === "Failed")
      throw new Error(`${payer.name}'s payment failed: ${sent.failed_error ?? "no reason given"}`);
    return undefined;
  });
}

/** Waits until the payer's payment succeeds; throws if it fails. */
export function waitForPaymentSuccess(payer: FiberNode, paymentHash: string): Promise<Payment> {
  return waitFor(`${payer.name}'s payment to succeed`, async () => {
    const sent = await getPayment(payer, paymentHash);
    if (sent?.status === "Success") return sent;
    if (sent?.status === "Failed")
      throw new Error(`${payer.name}'s payment failed: ${sent.failed_error ?? "no reason given"}`);
    return undefined;
  });
}

// ------------------------------------------------------------ helpers

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Polls every 250 ms until `check` returns a value. `check` throws to stop early on a final failure. */
export async function waitFor<T>(what: string, check: () => Promise<T | undefined>, timeoutMs = 60_000): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const value = await check();
    if (value !== undefined) return value;
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`);
    await sleep(250);
  }
}

/** Reads `<payment hash H> [--watch]` from the command line, or exits with a usage line. */
export function readHashArgs(script: string): { paymentHash: string; watch: boolean } {
  const args = process.argv.slice(2);
  const paymentHash = args.find((arg) => arg !== "--watch");
  if (paymentHash === undefined || !/^0x[0-9a-fA-F]{64}$/.test(paymentHash)) {
    console.error(`Usage: npm run ${script} -- <payment hash H, 0x + 64 hex> [--watch]`);
    process.exit(1);
  }
  return { paymentHash, watch: args.includes("--watch") };
}
