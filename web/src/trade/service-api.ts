// Calls to the swap service (swap/service/server.ts), through the dev server's /api proxy (vite.config.ts).
// P1-7 points SERVICE_URL at the deployed service. Amounts come as decimal strings of base units.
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

async function call<T>(path: string, body: object): Promise<T> {
  const response = await fetch(`${SERVICE_URL}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const reply = (await response.json().catch(() => ({}))) as Partial<T> & { error?: string };
  if (!response.ok) throw new Error(reply.error ?? `the swap service answered HTTP ${response.status}`);
  return reply as T;
}

/** A price for spending up to `maxCkb` shannons on cWBTC. */
export const requestQuote = (traderPubkey: string, maxCkb: bigint) =>
  call<QuoteReply>("/quotes", { traderPubkey, maxCkb: String(maxCkb) });

/** Starts the swap: the maker checks the trader's invoice and returns its own. */
export const startSwap = (quoteId: string, traderInvoice: string) =>
  call<StartReply>("/swaps", { quoteId, traderInvoice });

/** Has the maker open the trader's cWBTC channel (W6). */
export const requestCwbtcChannel = (traderPubkey: string) =>
  call<{ temporaryChannelId?: string }>("/cwbtc-channels", { traderPubkey });
