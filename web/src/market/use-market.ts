// The market column's data, from the swap service's price routes (Binance's prices, D17): the live price
// every 10 s, and a chart range's history every minute (the service keeps history a minute too).
import { useEffect, useState } from "react";
import { messageOf } from "../message-of.ts";
import { type PricesReply, requestHistory, requestPrices } from "../trade/service-api.ts";
import type { Point } from "./market-math.ts";

export const RANGES = ["1h", "24h", "1w", "1m", "1y"] as const;
export type Range = (typeof RANGES)[number];

export type Live = { ckbPerBtc: number; btcUsd: number; ckbUsd: number };
export type Polled<T> = { value?: T; error?: string };

const LIVE_MS = 10_000;
const HISTORY_MS = 60_000;

/**
 * Reads `load(key)` now and every `everyMs`, starting again when `key` changes, and not at all without one.
 * A failed read keeps the last value.
 */
function usePolled<T>(key: string | undefined, load: (key: string) => Promise<T>, everyMs: number): Polled<T> {
  const [state, setState] = useState<Polled<T> & { key?: string }>({});
  useEffect(() => {
    if (key === undefined) return;
    let shown = true;
    const read = () =>
      load(key).then(
        (value) => shown && setState({ key, value }),
        (error: unknown) =>
          shown &&
          setState((last) => ({ key, value: last.key === key ? last.value : undefined, error: messageOf(error) })),
      );
    read();
    const timer = setInterval(read, everyMs);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [key, load, everyMs]);
  return key !== undefined && state.key === key ? state : {};
}

const loadLive = async (): Promise<Live> => {
  const prices: PricesReply = await requestPrices();
  return { ckbPerBtc: Number(prices.ckbPerBtc), btcUsd: Number(prices.btcUsdt), ckbUsd: Number(prices.ckbUsdt) };
};

const loadHistory = async (range: string): Promise<Point[]> =>
  (await requestHistory(range)).points.map((point) => ({ atMs: point.atMs, value: Number(point.ckbPerBtc) }));

/** Binance's prices now, as the maker sees them. */
export const useLivePrice = (): Polled<Live> => usePolled("live", loadLive, LIVE_MS);

/** CKB per BTC over a range, oldest first; nothing for no range. */
export const useHistory = (range: Range | undefined): Polled<Point[]> => usePolled(range, loadHistory, HISTORY_MS);
