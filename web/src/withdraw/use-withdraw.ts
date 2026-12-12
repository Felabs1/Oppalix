// Following a withdrawal: the channels we asked to close, and where each one is now. A closed channel drops
// out of the ordinary channel list, so this reads them with include_closed (fiber.world RPC reference,
// list_channels) and asks CKB whether each closing transaction is committed. It checks every 3 s, one check
// at a time: the public Testnet RPC has answered slowly (test B, 2026-12-12). Channels already closing when
// the page loads (a reload mid-close) are followed too.
import type { Channel } from "@nervosnetwork/fiber-js";
import { useCallback, useEffect, useRef, useState } from "react";
import { isCwbtc } from "../channels/cwbtc-channel.ts";
import { fundingTxStatus as txStatus } from "../channels/funding-status.ts";
import { refreshChannels, useChannels } from "../channels/use-channels.ts";
import { MAKER } from "../fiber/maker.ts";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { type ChannelCoin, type Closing, closeChannel, closingOf } from "./close-channels.ts";

export type Tracked = { id: Channel["channel_id"]; coin: ChannelCoin };
export type Progress = Tracked & { closing: Closing; committed: boolean };

export type Withdraw = {
  progress: Progress[];
  /** A close is under way: some channel we follow isn't closed and committed yet. */
  active: boolean;
  /** Every channel we followed is closed and its closing transaction committed. */
  done: boolean;
  /** Why a close didn't start, or why the last check failed. */
  error?: string;
  close: (channels: Tracked[]) => Promise<void>;
};

const CHECK_MS = 3_000;

export function useWithdraw(): Withdraw {
  const channels = useChannels();
  const [tracked, setTracked] = useState<Tracked[]>([]);
  const [progress, setProgress] = useState<Progress[]>([]);
  const [closeError, setCloseError] = useState<string>();
  const [checkError, setCheckError] = useState<string>();
  const committed = useRef(new Set<string>());

  const follow = useCallback((more: Tracked[]) => {
    setTracked((list) => {
      const fresh = more.filter((channel) => !list.some((known) => known.id === channel.id));
      return fresh.length === 0 ? list : [...list, ...fresh];
    });
  }, []);

  const closing = channels.status === "read" ? channels.closing : undefined;
  useEffect(() => {
    if (!closing || closing.length === 0) return;
    follow(closing.map((c) => ({ id: c.channel_id, coin: isCwbtc(c.funding_udt_type_script) ? "cWBTC" : "CKB" })));
  }, [closing, follow]);

  const close = useCallback(
    async (list: Tracked[]) => {
      setCloseError(undefined);
      try {
        const fiber = await startNode();
        for (const channel of list) {
          try {
            await closeChannel(fiber, channel.id);
            follow([channel]);
          } catch (failure) {
            setCloseError(messageOf(failure));
          }
        }
        await refreshChannels();
      } catch (failure) {
        setCloseError(messageOf(failure));
      }
    },
    [follow],
  );

  const done = tracked.length > 0 && progress.length === tracked.length && progress.every((row) => row.committed);

  useEffect(() => {
    if (tracked.length === 0 || done) return;
    let shown = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      const { channels: list } = await (await startNode()).listChannels({ pubkey: MAKER.pubkey, include_closed: true });
      const rows = await Promise.all(
        tracked.map(async (channel): Promise<Progress> => {
          const found = list.find((listed) => listed.channel_id === channel.id);
          const state: Closing = found ? closingOf(found) : { state: "closing" };
          if (state.state === "closed" && state.txHash && !committed.current.has(channel.id)) {
            if ((await txStatus(state.txHash)).status === "committed") committed.current.add(channel.id);
          }
          return { ...channel, closing: state, committed: committed.current.has(channel.id) };
        }),
      );
      if (!shown) return;
      setProgress(rows);
      setCheckError(undefined);
    };
    const run = () => {
      check()
        .catch((failure: unknown) => shown && setCheckError(`Couldn't check the closing: ${messageOf(failure)}`))
        .finally(() => {
          if (shown) timer = setTimeout(run, CHECK_MS);
        });
    };
    run();
    return () => {
      shown = false;
      clearTimeout(timer);
    };
  }, [tracked, done]);

  const active = tracked.length > 0 && !done;
  const error = closeError ?? checkError;
  return { progress, active, done, close, ...(error === undefined ? {} : { error }) };
}
