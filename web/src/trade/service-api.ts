// Calls to the swap service (swap/service/server.ts), through the dev server's /api proxy (vite.config.ts).
// P1-7 points SERVICE_URL at the deployed service. Amounts come as decimal strings of base units.
import type { QuoteAsk } from "../../../swap/pricing/quote.ts";

const SERVICE_URL = "/api";

export type QuoteReply = {
  quoteId: string;
  ckbAmount: string;
  cwbtcAmount: string;
  ckbPerBtc: string;
  expiresAtMs: number;
  makerPubkey: string;
};
export type StartReply = { paymentHash: string; makerInvoice: string; payByMs: number };

export type PricesReply = { ckbPerBtc: string; btcUsdt: string; ckbUsdt: string };
export type HistoryReply = { points: { atMs: number; ckbPerBtc: string }[] };

/** POSTs `body` as JSON, or GETs when there's none. */
async function call<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(
    `${SERVICE_URL}${path}`,
    body && { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) },
  );
  const reply = (await response.json().catch(() => ({}))) as Partial<T> & { error?: string };
  if (!response.ok) throw new Error(reply.error ?? `the swap service answered HTTP ${response.status}`);
  return reply as T;
}

/** A price for spending up to `maxCkb` shannons on cWBTC, or for selling `cwbtcAmount` units (D28). */
export const requestQuote = (traderPubkey: string, ask: QuoteAsk) =>
  call<QuoteReply>("/quotes", {
    traderPubkey,
    side: ask.side,
    ...(ask.side === "buy" ? { maxCkb: String(ask.maxCkb) } : { cwbtcAmount: String(ask.cwbtcAmount) }),
  });

/** Starts the swap: the maker checks the trader's invoice and returns its own. */
export const startSwap = (quoteId: string, traderInvoice: string) =>
  call<StartReply>("/swaps", { quoteId, traderInvoice });

/** Has the maker open the trader's cWBTC channel (W6). */
export const requestCwbtcChannel = (traderPubkey: string) =>
  call<{ temporaryChannelId?: string }>("/cwbtc-channels", { traderPubkey });

/** Binance's live prices, as the maker sees them: CKB per BTC before the spread, and each coin in USDT. */
export const requestPrices = () => call<PricesReply>("/prices");

/** CKB per BTC over a chart range: 1h, 24h, 1w, 1m or 1y. */
export const requestHistory = (range: string) => call<HistoryReply>(`/prices/history?range=${range}`);
