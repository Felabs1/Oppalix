// The trader's two channels with our maker, read once for the whole page and shared by everything that
// shows them (setup steps, channel bars, swap). They're read every few seconds while one is opening, and
// every 10 s otherwise, so balances follow swaps. Panels call refreshChannels() after changing a channel.
// A channel that's closing (D30) is listed apart: it can't trade, and setup shouldn't read it as opening.
import type { Channel } from "@nervosnetwork/fiber-js";
import { useSyncExternalStore } from "react";
import { MAKER } from "../fiber/maker.ts";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { isCkbChannel } from "./ckb-channel.ts";
import { isCwbtc } from "./cwbtc-channel.ts";

export type Channels =
  | { status: "checking" }
  | { status: "failed"; error: string }
  | { status: "read"; ckb?: Channel; cwbtc?: Channel; closing: Channel[] };

const OPENING_MS = 3_000;
const READY_MS = 10_000;

let channels: Channels = { status: "checking" };
let started = false;
const listeners = new Set<() => void>();

export const isReady = (channel: Channel | undefined): boolean => channel?.state.state_name === "ChannelReady";
// list_channels leaves out Closed channels unless asked (fiber.world RPC reference), so closing ones are ShuttingDown.
const isClosing = (channel: Channel): boolean => channel.state.state_name === "ShuttingDown";

function show(next: Channels): void {
  channels = next;
  for (const listener of listeners) listener();
}

/** Reads both channels now. A failed read keeps the last good one, if there is one. */
export async function refreshChannels(): Promise<void> {
  try {
    const { channels: list } = await (await startNode()).listChannels({ pubkey: MAKER.pubkey });
    const open = list.filter((channel) => !isClosing(channel));
    show({
      status: "read",
      ckb: open.find(isCkbChannel),
      cwbtc: open.find((channel) => isCwbtc(channel.funding_udt_type_script)),
      closing: list.filter(isClosing),
    });
  } catch (error) {
    if (channels.status !== "read") show({ status: "failed", error: messageOf(error) });
  }
}

function scheduleNext(): void {
  const read = channels.status === "read" ? channels : undefined;
  const changing = read && ([read.ckb, read.cwbtc].some((c) => c && !isReady(c)) || read.closing.length > 0);
  setTimeout(() => refreshChannels().then(scheduleNext), changing ? OPENING_MS : READY_MS);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  if (!started) {
    started = true;
    refreshChannels().then(scheduleNext);
  }
  return () => listeners.delete(listener);
}

/** Both channels with the maker; the component updates when they change. */
export function useChannels(): Channels {
  return useSyncExternalStore(subscribe, () => channels);
}
