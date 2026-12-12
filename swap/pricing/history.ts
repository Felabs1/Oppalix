// CKB per BTC over a time range, for the trade page's chart. It comes from Binance's public kline data,
// the same source as the live price (D17): each point is BTC's USDT close divided by CKB's USDT close
// for the same bar. Answers are kept for a minute, so many open pages make few requests to Binance.
// Docs: https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md ("Kline/Candlestick data")

import { UNIT } from "../units/asset.ts";
import { formatAmount } from "../units/format.ts";
import { toUnits } from "./price.ts";

/** Bars per range: enough points for a smooth line, under Binance's 1000-bar limit per request. */
export const RANGES = {
  "1h": { interval: "1m", limit: 60 },
  "24h": { interval: "15m", limit: 96 },
  "1w": { interval: "2h", limit: 84 },
  "1m": { interval: "8h", limit: 90 },
  "1y": { interval: "1d", limit: 365 },
} as const;
export type Range = keyof typeof RANGES;

/** One bar: when it opened, and CKB per BTC at its close, e.g. "30969412.53263707". */
export type HistoryPoint = { atMs: number; ckbPerBtc: string };

const KLINES_URL = "https://data-api.binance.vision/api/v3/klines";
const CACHE_MS = 60_000;
const FETCH_TIMEOUT_MS = 8_000;
const cache = new Map<Range, { points: HistoryPoint[]; fetchedAtMs: number }>();

export const isRange = (value: string): value is Range => Object.hasOwn(RANGES, value);

/** Each bar's close by its open time. Binance's rows start [openTime, open, high, low, close, ...]. */
export function closesByTime(symbol: string, body: unknown): Map<number, bigint> {
  if (!Array.isArray(body)) throw new Error(`Binance's ${symbol} bars aren't a list`);
  const closes = new Map<number, bigint>();
  for (const row of body) {
    if (!Array.isArray(row) || typeof row[0] !== "number") throw new Error(`a ${symbol} bar isn't a list`);
    closes.set(row[0], toUnits(symbol, row[4]));
  }
  return closes;
}

/** CKB per BTC for every bar both symbols have, oldest first. */
export function ckbPerBtcSeries(btc: Map<number, bigint>, ckb: Map<number, bigint>): HistoryPoint[] {
  const points: HistoryPoint[] = [];
  for (const [atMs, btcClose] of btc) {
    const ckbClose = ckb.get(atMs);
    if (ckbClose !== undefined) points.push({ atMs, ckbPerBtc: formatAmount((btcClose * UNIT) / ckbClose) });
  }
  return points.sort((a, b) => a.atMs - b.atMs);
}

async function fetchCloses(symbol: string, range: Range): Promise<Map<number, bigint>> {
  const { interval, limit } = RANGES[range];
  const url = `${KLINES_URL}?symbol=${symbol}&interval=${interval}&limit=${limit}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  if (!response.ok) throw new Error(`Binance answered HTTP ${response.status} for ${symbol} bars`);
  return closesByTime(symbol, await response.json());
}

/** The range's points, from the cache if they're under a minute old. */
export async function priceHistory(range: Range, nowMs: number): Promise<HistoryPoint[]> {
  const cached = cache.get(range);
  if (cached && nowMs - cached.fetchedAtMs < CACHE_MS) return cached.points;
  const [btc, ckb] = await Promise.all([fetchCloses("BTCUSDT", range), fetchCloses("CKBUSDT", range)]);
  const points = ckbPerBtcSeries(btc, ckb);
  cache.set(range, { points, fetchedAtMs: nowMs });
  return points;
}
