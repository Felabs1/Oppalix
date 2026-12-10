// P0-4: one line showing where a swap stands on both nodes.
//
// Usage: npm run status -- <payment hash H> [--watch]
// With --watch it checks every 15 s and prints a line only when something
// changes, so a long test (scenario C runs ~4 h) leaves a short log.
// It only reads; it never settles or cancels anything.

import { type Channel, isCwbtcChannel, listChannels } from "../fiber/channels.ts";
import {
  describePayment,
  getInvoiceStatus,
  getPayment,
  maker,
  nodePubkey,
  readHashArgs,
  sleep,
  trader,
} from "../fiber/fiber.ts";
import type { FiberNode } from "../fiber/rpc.ts";
import { heldTlcDirection } from "../protocol/recovery.ts";
import { formatAmount } from "../units/format.ts";
import { fromHex } from "../units/hex.ts";

const { paymentHash, watch } = readHashArgs("status");
const POLL_MS = 15_000;

function clock(ms: bigint): string {
  return new Date(Number(ms)).toLocaleString("en-GB", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** e.g. "invoice Received, payment Failed (InvoiceCancelled)"; "none" where the node has neither. */
async function nodeSummary(node: FiberNode): Promise<string> {
  const invoice = await getInvoiceStatus(node, paymentHash);
  const payment = await getPayment(node, paymentHash);
  return `${node.name}: invoice ${invoice ?? "none"}, payment ${describePayment(payment)}`;
}

/** One channel, seen from the trader: state, balances, and any payment with this hash it still holds. */
function channelSummary(channel: Channel): string {
  const asset = isCwbtcChannel(channel) ? "cWBTC" : "CKB";
  const balances = `trader ${formatAmount(fromHex(channel.local_balance))} / maker ${formatAmount(fromHex(channel.remote_balance))}`;
  const held = channel.pending_tlcs
    .filter((tlc) => tlc.payment_hash === paymentHash && heldTlcDirection(tlc.status) !== null)
    .map((tlc) => {
      const direction = heldTlcDirection(tlc.status) === "out" ? "trader->maker" : "maker->trader";
      return `, ${direction} locked until ${clock(fromHex(tlc.expiry))}`;
    });
  return `${asset} ${channel.state.state_name} ${balances}${held.join("")}`;
}

const makerPubkey = await nodePubkey(maker);

let lastLine = "";
for (;;) {
  const channels = await listChannels(trader, makerPubkey);
  const line = [
    await nodeSummary(maker),
    await nodeSummary(trader),
    `channels: ${channels.map(channelSummary).join(" ; ")}`,
  ].join(" | ");
  if (line !== lastLine) console.log(`[${new Date().toISOString()}] ${line}`);
  lastLine = line;
  if (!watch) break;
  await sleep(POLL_MS);
}
