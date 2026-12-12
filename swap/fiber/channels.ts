// The channels between our nodes, and the payments (TLCs) they hold.
// Fields follow list_channels in https://www.fiber.world/docs/api-reference

import { heldTlcDirection } from "../maker/recovery.ts";
import { CWBTC } from "../units/asset.ts";
import { formatAmount } from "../units/format.ts";
import { fromHex } from "../units/hex.ts";
import { amountOf, type Coin, type Legs } from "../units/legs.ts";
import type { FiberNode } from "./rpc.ts";

export type Tlc = { payment_hash: string; amount: string; expiry: string; status: unknown };

export type Channel = {
  channel_id: string;
  state: { state_name: string };
  funding_udt_type_script: { code_hash: string; args: string } | null;
  local_balance: string;
  remote_balance: string;
  pending_tlcs: Tlc[];
};

export type Asset = Coin;

/** The node's channels; only those with `peer` if given. */
export async function listChannels(node: FiberNode, peer?: string): Promise<Channel[]> {
  const params = peer === undefined ? {} : { pubkey: peer };
  return (await node.call<{ channels: Channel[] }>("list_channels", params)).channels;
}

export function isCwbtcChannel(channel: Channel): boolean {
  const udt = channel.funding_udt_type_script;
  return udt !== null && udt.code_hash === CWBTC.code_hash && udt.args === CWBTC.args;
}

function holds(asset: Asset, channel: Channel): boolean {
  return asset === "CKB" ? channel.funding_udt_type_script === null : isCwbtcChannel(channel);
}

/** The node's ready CKB and cWBTC channels with `peer`; either may be missing. */
export async function readyChannels(
  node: FiberNode,
  peer: string,
): Promise<{ ckb: Channel | undefined; cwbtc: Channel | undefined }> {
  const ready = (await listChannels(node, peer)).filter((c) => c.state.state_name === "ChannelReady");
  return { ckb: ready.find((c) => holds("CKB", c)), cwbtc: ready.find((c) => holds("cWBTC", c)) };
}

/**
 * Why the maker's two channels with a trader can't carry a swap, or undefined if
 * they can: the trader's side must cover what it pays, the maker's side what it
 * pays out. Seen from the maker, the trader's side is remote and its own is local.
 */
export function cannotCarry(
  channels: { ckb?: Channel; cwbtc?: Channel },
  { traderPays, traderGets }: Legs,
  amounts: { ckbAmount: bigint; cwbtcAmount: bigint },
): string | undefined {
  const { ckb, cwbtc } = channels;
  if (!ckb || !cwbtc) return "the maker has no ready CKB and cWBTC channels with this trader";
  const channel = (coin: Coin) => (coin === "CKB" ? ckb : cwbtc);
  if (fromHex(channel(traderPays).remote_balance) < amountOf(traderPays, amounts))
    return `the trader's ${traderPays} channel can't cover this`;
  const makerHas = fromHex(channel(traderGets).local_balance);
  if (makerHas < amountOf(traderGets, amounts))
    return `the maker holds only ${formatAmount(makerHas)} ${traderGets} on its side of this channel`;
  return undefined;
}

/** The node's two ready channels with `peer`: one for CKB and one for cWBTC. Throws if either is missing. */
export async function readyChannelPair(node: FiberNode, peer: string): Promise<{ ckb: Channel; cwbtc: Channel }> {
  const { ckb, cwbtc } = await readyChannels(node, peer);
  if (!ckb || !cwbtc)
    throw new Error(`${node.name} needs a ready CKB channel and a ready cWBTC channel (README step 6)`);
  return { ckb, cwbtc };
}

/** The TLC with this payment hash in the node's CKB or cWBTC channel with `peer`, if there is one. */
export async function findTlc(
  node: FiberNode,
  peer: string,
  asset: Asset,
  paymentHash: string,
): Promise<Tlc | undefined> {
  const channel = (await listChannels(node, peer)).find((c) => holds(asset, c));
  return channel?.pending_tlcs.find((t) => t.payment_hash === paymentHash);
}

/** Whether one of the node's channels still holds a TLC it sent with this hash (D14). */
export async function hasOutgoingTlc(node: FiberNode, paymentHash: string): Promise<boolean> {
  const channels = await listChannels(node);
  return channels.some((channel) =>
    channel.pending_tlcs.some((tlc) => tlc.payment_hash === paymentHash && heldTlcDirection(tlc.status) === "out"),
  );
}
