// Withdrawing (D30): the browser node closes the trader's channels cooperatively, so each side goes to the
// shutdown script named when the channel opened; the trader's is the JoyID lock (CkbChannelPanel,
// CwbtcChannelPanel). shutdown_channel with force false and no close_script uses that saved script, and the
// node that starts the close pays its fee from its side (fiber.world RPC reference, shutdown_channel).
// Testnet test A (2026-12-12) showed both sides and both reserves landing exactly, JoyID lock included.
import type { Channel, Fiber } from "@nervosnetwork/fiber-js";
import { messageOf } from "../message-of.ts";

export type ChannelCoin = "CKB" | "cWBTC";

const CKB = 100_000_000n;
/**
 * The CKB each side locked as reserve, which also comes back when the channel closes: 100 CKB for a
 * standard V2 CKB channel (fiber.world, Network Resources) and 185 CKB for a Testnet cWBTC channel
 * (fiber.world, Transfer Stablecoins). Test A got back 100 and 185 CKB, less the closing fee.
 */
export const RESERVE: Record<ChannelCoin, bigint> = { CKB: 100n * CKB, cWBTC: 185n * CKB };

/** A payment is held in the channel: a swap is still running, so it isn't the moment to close. */
export const swapInFlight = (channel: Channel): boolean =>
  BigInt(channel.offered_tlc_balance) + BigInt(channel.received_tlc_balance) > 0n;

/** Can be closed now: ready, with no swap running. */
export const canClose = (channel: Channel | undefined): channel is Channel =>
  channel?.state.state_name === "ChannelReady" && !swapInFlight(channel);

export type Closing = { state: "closing" } | { state: "closed"; cooperative: boolean; txHash?: string };

/** Where a channel is after we asked it to close. Still ChannelReady means Shutdown hasn't been exchanged yet. */
export function closingOf(channel: Channel): Closing {
  if (channel.state.state_name !== "Closed") return { state: "closing" };
  return {
    state: "closed",
    // Flags are joined with "|"; UNCOOPERATIVE_LOCAL also contains the word, so match whole flags.
    cooperative: channel.state.state_flags.split("|").includes("COOPERATIVE"),
    ...(channel.shutdown_transaction_hash ? { txHash: channel.shutdown_transaction_hash } : {}),
  };
}

/** Starts a cooperative close. The channel then moves to ShuttingDown, and Closed once the maker agrees. */
export async function closeChannel(fiber: Fiber, channelId: Channel["channel_id"]): Promise<void> {
  try {
    await fiber.shutdownChannel({ channel_id: channelId, force: false });
  } catch (error) {
    throw new Error(closeError(messageOf(error)));
  }
}

/**
 * The reason to show when a close is refused. A cooperative close needs both nodes online; Fiber's
 * troubleshooting names the error "Cannot cooperatively shutdown channel ... while peer is offline".
 */
export function closeError(message: string): string {
  return /offline/i.test(message)
    ? "The maker is offline, so your channels can't close right now. Try again in a minute."
    : `The channel didn't start closing: ${message}`;
}
