// The swap service's HTTP API (P0-6), on Node's built-in http module.
//
// Usage: npm run service
// Listens on 127.0.0.1:8300 only, like the node's RPC (D8). The maker's node must be running.
// ALLOWED_ORIGIN (e.g. https://oppalix.felabs.dev) lets that one site call the API from a browser (CORS).
//
//   POST /quotes             { traderPubkey, maxCkb }      -> a buy quote, with the maker's pubkey
//                            { traderPubkey, side: "sell", cwbtcAmount } -> a sell quote (D28)
//   POST /swaps              { quoteId, traderInvoice }    -> paymentHash, makerInvoice, payByMs
//   GET  /swaps/<paymentHash>                              -> where the swap stands
//   POST /cwbtc-channels     { traderPubkey }               -> temporaryChannelId, cwbtc (W6)
//   GET  /prices                                           -> ckbPerBtc, btcUsdt, ckbUsdt (the chart's live price)
//   GET  /prices/history?range=1h|24h|1w|1m|1y              -> points: [{ atMs, ckbPerBtc }]
//
// Amounts are whole base units written as decimal strings ("1000000000" = 10 CKB); prices are decimals.
// Errors come back as { error } with 400, 404, 409, 410 or 503 (see service.ts).

import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { isRange, priceHistory } from "../pricing/history.ts";
import { livePrices } from "../pricing/price.ts";
import { errorMessage } from "../units/format.ts";
import { openCwbtcChannel } from "./cwbtc-channel.ts";
import { requestQuote, ServiceError, startService, startSwap, swapStatus } from "./service.ts";

const HOST = "127.0.0.1";
const PORT = Number(process.env.PORT ?? 8300);
const MAX_BODY_BYTES = 16 * 1024;
const STATUS = { bad_request: 400, not_found: 404, conflict: 409, gone: 410, unavailable: 503 } as const;
const PUBKEY = /^0[23][0-9a-f]{64}$/; // a compressed public key, as node_info shows it
const HASH = /^0x[0-9a-f]{64}$/;
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN; // unset: no other site may call (local dev uses Vite's proxy)
const PREFLIGHT_MAX_AGE_S = 7200; // Chromium's cap (MDN, Access-Control-Max-Age)

/** CORS for the web app's own domain (MDN's CORS guide). Returns true when it answered a preflight. */
function allowCrossSite(req: IncomingMessage, res: ServerResponse): boolean {
  if (!ALLOWED_ORIGIN) return false;
  res.setHeader("vary", "origin"); // the answer depends on who asks
  if (req.headers.origin === ALLOWED_ORIGIN) res.setHeader("access-control-allow-origin", ALLOWED_ORIGIN);
  if (req.method !== "OPTIONS") return false;
  res
    .writeHead(204, {
      "access-control-allow-methods": "GET, POST",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": String(PREFLIGHT_MAX_AGE_S),
    })
    .end();
  return true;
}

function send(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body, (_key, value: unknown) => (typeof value === "bigint" ? value.toString() : value)));
}

const badRequest = (text: string): ServiceError => new ServiceError("bad_request", text);

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw badRequest("the request body is too large");
    chunks.push(chunk);
  }
  let body: unknown;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw badRequest("the request body isn't JSON");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body))
    throw badRequest("the body must be a JSON object");
  return body as Record<string, unknown>;
}

function field(body: Record<string, unknown>, key: string, pattern: RegExp, expected: string): string {
  const value = body[key];
  if (typeof value !== "string" || !pattern.test(value)) throw badRequest(`${key} must be ${expected}`);
  return value;
}

/** Prices come from Binance; when it can't be read, the price is unavailable, not the service broken. */
async function fromBinance<T>(read: () => T | Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (err) {
    throw new ServiceError("unavailable", errorMessage(err));
  }
}

async function route(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  if (req.method === "GET" && path === "/prices")
    return send(res, 200, await fromBinance(() => livePrices(Date.now())));
  if (req.method === "GET" && path === "/prices/history") {
    const range = url.searchParams.get("range") ?? "";
    if (!isRange(range)) throw badRequest("range must be 1h, 24h, 1w, 1m or 1y");
    return send(res, 200, { points: await fromBinance(() => priceHistory(range, Date.now())) });
  }
  if (req.method === "POST" && path === "/quotes") {
    const body = await readJson(req);
    const traderPubkey = field(body, "traderPubkey", PUBKEY, "a node pubkey (66 hex characters)");
    if (body.side === "sell") {
      const units = field(body, "cwbtcAmount", /^\d{1,20}$/, "a whole number of cWBTC units, as a string");
      return send(res, 200, await requestQuote(traderPubkey, { side: "sell", cwbtcAmount: BigInt(units) }));
    }
    if (body.side !== undefined && body.side !== "buy") throw badRequest('side must be "buy" or "sell"');
    const maxCkb = BigInt(field(body, "maxCkb", /^\d{1,20}$/, "a whole number of shannons, as a string"));
    return send(res, 200, await requestQuote(traderPubkey, { side: "buy", maxCkb }));
  }
  if (req.method === "POST" && path === "/swaps") {
    const body = await readJson(req);
    const quoteId = field(body, "quoteId", /^[0-9a-f-]{36}$/, "a quote id");
    const traderInvoice = field(body, "traderInvoice", /^fibt[0-9a-z]{20,}$/, "a Testnet invoice address (fibt…)");
    return send(res, 200, await startSwap(quoteId, traderInvoice));
  }
  if (req.method === "POST" && path === "/cwbtc-channels") {
    const body = await readJson(req);
    const traderPubkey = field(body, "traderPubkey", PUBKEY, "a node pubkey (66 hex characters)");
    return send(res, 200, await openCwbtcChannel(traderPubkey));
  }
  const hash = path.startsWith("/swaps/") ? path.slice("/swaps/".length) : "";
  if (req.method === "GET" && HASH.test(hash)) return send(res, 200, swapStatus(hash));
  send(res, 404, { error: "no such endpoint" });
}

// Node's docs: set a request timeout when no proxy sits in front. As an option it also caps the headers timeout.
const server = createServer({ requestTimeout: 30_000 }, (req, res) => {
  if (allowCrossSite(req, res)) return;
  route(req, res).catch((err: unknown) => {
    if (err instanceof ServiceError) return send(res, STATUS[err.code], { error: err.message });
    console.error(`[${new Date().toISOString()}] ${req.method} ${req.url}: ${String(err)}`);
    send(res, 500, { error: "internal error; see the service's output" });
  });
});

const started = await startService();
server.listen(PORT, HOST, () => {
  const dropped = started.droppedLastLine ? " | dropped a cut-off last line" : "";
  const site = ALLOWED_ORIGIN ? ` | allows ${ALLOWED_ORIGIN}` : "";
  console.log(
    `Swap service on http://${HOST}:${PORT} | ${started.swaps} swaps in the log, ${started.resumed} resumed${dropped}${site}`,
  );
});
