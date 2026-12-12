// BTC and CKB prices from Binance's public market data (D17), fetched in the
// background. The service quotes only from a price under 30 s old, and never
// falls back to a fixed rate.
// Docs: https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md
// ("Symbol price ticker", "LIMITS"); data-api.binance.vision serves market data only.

import { UNIT } from "../units/asset.ts";
import { errorMessage, formatAmount } from "../units/format.ts";
import { ckbPerBtc, type Prices } from "./quote.ts";

const PRICES_URL = `https://data-api.binance.vision/api/v3/ticker/price?symbols=${encodeURIComponent('["BTCUSDT","CKBUSDT"]')}`;
export const PRICE_REFRESH_MS = 10_000;
export const MAX_PRICE_AGE_MS = 30_000;
const FETCH_TIMEOUT_MS = 8_000;
const DEFAULT_BACKOFF_MS = 60_000;

let latest: { prices: Prices; fetchedAtMs: number } | undefined;
let lastError = "no price fetched yet";

/** "0.00153200" -> 153200n. Binance gives prices with 8 decimals; anything else is unexpected. */
export function toUnits(symbol: string, text: unknown): bigint {
  const match = typeof text === "string" ? /^(\d+)(?:\.(\d{1,8}))?$/.exec(text) : null;
  if (!match) throw new Error(`Binance's ${symbol} price isn't a decimal with at most 8 places: ${String(text)}`);
  const units = BigInt(match[1] ?? "0") * UNIT + BigInt((match[2] ?? "").padEnd(8, "0"));
  if (units === 0n) throw new Error(`Binance's ${symbol} price is 0`);
  return units;
}

/** Reads Binance's answer, a list of { symbol, price }. */
export function parsePrices(body: unknown): Prices {
  if (!Array.isArray(body)) throw new Error("Binance's answer isn't a list");
  const priceOf = (symbol: string): bigint => {
    const entry: unknown = body.find(
      (e: unknown) => typeof e === "object" && e !== null && "symbol" in e && e.symbol === symbol,
    );
    if (typeof entry !== "object" || entry === null || !("price" in entry))
      throw new Error(`Binance's answer has no ${symbol} price`);
    return toUnits(symbol, entry.price);
  };
  return { btcUsdt: priceOf("BTCUSDT"), ckbUsdt: priceOf("CKBUSDT") };
}

/** Starts fetching every 10 s. After HTTP 429 or 418 it waits as long as Binance's Retry-After says. */
export function startPriceFeed(): void {
  void refresh();
}

async function refresh(): Promise<void> {
  let nextMs = PRICE_REFRESH_MS;
  try {
    const response = await fetch(PRICES_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (response.status === 429 || response.status === 418) {
      // Binance's docs: back off, or repeated requests lead to an IP ban (418).
      const seconds = Number(response.headers.get("retry-after"));
      nextMs = Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_BACKOFF_MS;
      throw new Error(`Binance's rate limit (HTTP ${response.status}); trying again in ${nextMs / 1000} s`);
    }
    if (!response.ok) throw new Error(`Binance answered HTTP ${response.status}`);
    latest = { prices: parsePrices(await response.json()), fetchedAtMs: Date.now() };
    lastError = "";
  } catch (err) {
    lastError = errorMessage(err);
  }
  setTimeout(() => void refresh(), nextMs).unref(); // unref: the timer alone doesn't keep the process running
}

/** The latest prices if they're under MAX_PRICE_AGE_MS old; otherwise an error saying why not. */
export function currentPrices(nowMs: number): Prices {
  if (latest === undefined || nowMs - latest.fetchedAtMs > MAX_PRICE_AGE_MS)
    throw new Error(`no fresh price${lastError ? `: ${lastError}` : ""}`);
  return latest.prices;
}

/** The latest prices for people: CKB per BTC before the spread, and each coin in USDT. */
export function livePrices(nowMs: number): { ckbPerBtc: string; btcUsdt: string; ckbUsdt: string } {
  const prices = currentPrices(nowMs);
  return { ckbPerBtc: ckbPerBtc(prices), btcUsdt: formatAmount(prices.btcUsdt), ckbUsdt: formatAmount(prices.ckbUsdt) };
}
