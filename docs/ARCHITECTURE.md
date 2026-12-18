# Architecture

> **Status: early build.** Implemented so far: the two Testnet nodes, their channels, the swap protocol as a script, and the swap service with its HTTP API (`swap/`). The web app and Lightning are still planned. The design follows the Fiber v0.10.1 docs; sources are listed at the end.

## Overview

```
+--------------------------+    JSON over HTTP        +--------------------------+
|  Trader web app          | -----------------------> |  Swap service            |
|  - CKB wallet (CCC)      |                          |  - quote engine          |
|  - Fiber node in the     |                          |  - swap state machine    |
|    browser (fiber-js)    |                          |  - Fiber RPC client      |
+------------+-------------+                          |  - store, HTTP API       |
             |                                        +------------+-------------+
             | Fiber P2P over WSS                                  | Fiber JSON-RPC
             | (direct, through our                                | 127.0.0.1:8227
             |  Cloudflare tunnel, D21)                            v
             |                                        +--------------------------+
             +--------------------------------------> |  Maker node (fnn)        |
                                                      |  CKB + cWBTC channels    |
                                                      +------------+-------------+
                                                                   |
                                                                   v
                                                  CKB Testnet (channel open / close only)
```

## Components

### 1. Maker node
- Fiber's native node `fnn` v0.10.1. Locally it runs as the native binary (D5). The deployed maker will run on a Google Cloud free-trial VM in Europe (D22); whether it runs there in Docker or as the native binary is decided in P1-7.
- It holds Oppalix's liquidity: CKB channels and cWBTC channels with traders.
- JSON-RPC listens on `127.0.0.1:8227` only. P2P uses port `8228`, for both plain TCP and WebSocket (`/tcp/8228/ws`), as its startup log shows.
- Folder: `nodes/maker/`. Only `config.yml` is in git; the encrypted key, database and backups stay local.

### 2. Swap service (our backend)

| Module | Job |
|---|---|
| Quote engine | Prices a requested swap from Binance's BTC and CKB prices (D17) and returns a quote with an expiry time |
| Swap state machine | Runs each swap to the end from the maker node's state, logs each action before taking it, and resumes after a crash or error (D18) |
| Fiber RPC client | Calls the maker node's JSON-RPC |
| Store | Keeps quotes and swap state in an append-only log file: each action is written before it happens, and the file is replayed on start (D16) |
| HTTP API | Lets the trader app ask for quotes, start swaps and follow their status (D18) |

It's written in TypeScript (D11). The service and the swap script share the same modules, in eight folders of 3 to 10 files each:

| Folder | Job |
|---|---|
| `swap/cli/` | Commands a person runs: the swap script, `recover`, `status`, the trader client |
| `swap/service/` | The maker's long-running swap service: HTTP API, swap loops, the log |
| `swap/pricing/` | Binance prices and quotes |
| `swap/protocol/` | The rules both sides follow, and the trader's steps |
| `swap/maker/` | The maker's steps: its invoices, paying out, and what to do after a crash |
| `swap/fiber/` | Talking to a Fiber node |
| `swap/units/` | cWBTC's script and units, which coin each leg moves, formatting, RPC hex |
| `swap/measure/` | Measurement logic for P0-7: round summaries, percentiles and the held-round barrier |

| File | Layer | Job |
|---|---|---|
| `swap/cli/run-swap.ts` | Entry point | Runs one full swap between the local nodes by calling the trader's and the maker's steps in order, and prints them. `STOP_AFTER=4…7` stops it after that step, like a crash |
| `swap/cli/recover.ts` | Entry point | The maker's routine after a crash: reads its node, then settles, cancels or waits |
| `swap/cli/status.ts` | Entry point | One line showing where a swap stands on both nodes; read-only |
| `swap/cli/trade.ts` | Entry point | `npm run trade`: one trader's swap through the API (a buy, or a sell with `--sell UNITS`), printed step by step, then a balance check |
| `swap/cli/measure.ts` | Entry point | `npm run measure`: sequential, burst and held rounds of 1 CKB swaps through the API; prints a summary per round and saves every swap's timings to `data/` (D19) |
| `swap/service/server.ts` | Entry point | `npm run service`: the HTTP API on `127.0.0.1:8300`. Checks each request's shape, maps refusals to HTTP codes. Also serves the page's live price and price history (D27). Quotes buys and sells (D28) |
| `swap/service/service.ts` | Service | What the API asks for: quotes, starting a swap (steps 3 and 4, one at a time), swap status; resumes unfinished swaps on start |
| `swap/service/runner.ts` | Service | One loop per swap: reads the maker's node, asks `nextStep`, and pays out, settles, cancels or finishes |
| `swap/service/journal.ts` | Service | The in-memory ledger of quotes and swaps, rebuilt from the log on start; every change is logged before it's applied |
| `swap/service/store.ts` | Data access | The append-only log file: flushed appends, and loading that drops a cut-off last line (D16) |
| `swap/service/lifecycle.ts` | Logic | The log's line types, replaying them into swaps, and `nextStep`: D14's rules plus the service's (D18) |
| `swap/pricing/price.ts` | Data access | Binance prices on a 10 s timer; refuses to price from a stale or failed fetch (D17) |
| `swap/pricing/history.ts` | Data access | The chart's history: Binance's kline closes, BTC divided by CKB bar by bar, kept 60 s per range (D27) |
| `swap/pricing/quote.ts` | Logic | Pricing in exact integers, always rounding against the trader by less than a unit: a buy gets whole cWBTC units for CKB rounded up to the shannon, a sell gets CKB rounded down (D28); the spread, quote expiry |
| `swap/maker/maker.ts` | Role | The maker's steps 3, 4 and 8: checking the trader's invoice, its own hold invoice, settling. Each returns what it learned |
| `swap/maker/payout.ts` | Role | The maker's step 6: `planPayout`, then `sendPayout` |
| `swap/protocol/trader.ts` | Role | The trader's steps 2, 5 and 7. The browser app does them through fiber-js |
| `swap/protocol/trade-client.ts` | Role | The trader's whole swap through the service's API, reporting each step. Cancels its own invoice if the swap stops before `P` is revealed |
| `swap/protocol/checks.ts` | Logic | What each side checks before acting: the other side's invoice, the learned secret |
| `swap/protocol/timing.ts` | Logic | Lock times: our settings (D13), the maker's deadline, the half-time cap |
| `swap/maker/recovery.ts` | Logic | What the maker does after a crash (`recoveryAction`) |
| `swap/fiber/fiber.ts` | Data access | The two nodes; invoice and payment queries ("not found" becomes `null`); settle, cancel and the waits |
| `swap/fiber/channels.ts` | Data access | Channel queries: the CKB/cWBTC channel pair, whether both can carry a swap, finding a swap's TLC, whether an outgoing TLC is still pending |
| `swap/fiber/rpc.ts` | Transport | JSON-RPC client. Throws on every error, so a failed call never looks like an empty result |
| `swap/units/asset.ts`, `format.ts`, `hex.ts` | Logic | cWBTC's script and 8-decimal units; amounts, minutes and error messages for people; RPC hex |
| `swap/units/legs.ts` | Logic | Which coin each leg of a buy or a sell moves, and the token script its invoice carries (D28) |
| `swap/measure/summary.ts`, `stats.ts` | Logic | A round's summary: completed, swaps per second, median, p95, stage medians, failures, balance check; nearest-rank percentiles (D19) |
| `swap/measure/barrier.ts` | Logic | Holds a round's swaps until all have arrived or left, or a time limit passes, so they're in flight together (D19) |
| `*.test.ts` | Tests | Next to the module they test, one per logic module, with real `parse_invoice` output as fixtures |

Imports flow one way: entry points → service → roles → data access → transport, and every layer may use the logic modules. Between folders, the one import that points back is `fiber/` using `protocol/`'s invoice type and `maker/`'s invoice and payment states and `heldTlcDirection`, which are logic. The logic modules never call a node, so they're tested without one.

### 3. Trader app
- A web app that connects a CKB wallet through CCC (for example JoyID).
- It runs a Fiber node inside the browser with `@nervosnetwork/fiber-js`.
- It opens its CKB channel with **external funding**, so the wallet keeps its key. The maker opens the cWBTC channel to it, and the browser node pays that channel's 185 CKB reserve from its own stored CKB key, which the wallet tops up first (D24).
- **Two pages (D38):** a landing page at `/` (`web/index.html`) and the app at `/app/` (`web/app/index.html`).
- For the hackathon it runs in Chromium browsers only (D23). It buys cWBTC with CKB and sells it back (D28). The code lives in `web/`, a separate npm project.
- **The browser node (P1-3 W2):** fiber-js 0.10.1 with the config in `web/public/fiber-testnet.yml` (no announced address, no bootnodes, nothing accepted automatically). Its node key and CKB key are stored in local storage, and its state in IndexedDB under `oppalix-testnet`. Only one tab runs it at a time. It dials the maker's built-in pubkey and address directly.
- **The page (D27):** Felix's Trading App design, in `web/src/`:

  | Folder | Job |
  |---|---|
  | `page/` | Header (the maker's pill, the wallet button and menu (D29), the theme button), footer with the browser node, the light/dark choice, the two-column frame, and which page shows (`use-view.ts`: trading, or the profile at `#profile`, D34) |
  | `profile/` | Your profile page (D34): your address and total, then what's in your channels with Withdraw under it, and what's in your JoyID wallet |
  | `market/` | Pair, live price, 24h stats, range buttons and the SVG chart, from the service's `/prices` routes |
  | `trade/` | The trade card with Buy and Sell tabs (D28): live quote, swap steps (`trade.ts`), the service client |
  | `swap-dialog/` | The modal a swap shows in: each step, then what the trader got or why it stopped (D34) |
  | `setup/` | The four setup steps, shown in the trade card's place until done |
  | `holdings/` | "Your channels" table, and the profile page's balance groups worked out (`balances.ts`, D34), including the wallet's cWBTC and the CKB its cells hold (`wallet-cwbtc.ts`), and the CKB in its other cells (`wallet-capacity.ts`, D31) |
  | `withdraw/` | Withdrawing (D30): closing both channels cooperatively and following each close, then sending the node's own CKB and cWBTC to the wallet. The steps sit on the profile page; a card shows their progress on the trading page (D34) |
  | `channels/`, `wallet/`, `fiber/` | Channel, wallet and node logic, shared by the above (`use-channels.ts` reads both channels once for the page) |
  | `ui/` | Coin badges, icons, cards, chips and the Copy button |
  | `landing/` | The landing page at `/` (D38): the live market, speed or safety, the swap's two seconds, the video and three steps. The app itself is at `/app/` |

- For early testing, the trader is a second native `fnn` node in `nodes/trader/`. It uses P2P `127.0.0.1:8238` and RPC `127.0.0.1:8237`, and is driven by scripts.

### 4. CKB Testnet
Used only for channel funding and channel closing transactions. Trades themselves never touch the chain.

### 5. Later: Lightning leg
Fiber's Cross-Chain Hub (CCH) plus an LND node. The docs describe CCH as a prototype, and it uses a wrapped BTC token on CKB.

## How the components communicate

| From → To | Channel | Notes |
|---|---|---|
| Trader app → Swap service | JSON over HTTP on `127.0.0.1:8300` (D18) | Quotes, starting a swap, swap status. Deployed, it's published at `https://oppalix-api.felabs.dev` through the Cloudflare tunnel, which provides TLS (D21). CORS lets only `https://oppalix.felabs.dev` call it from a browser (D33). Auth and rate limits still need adding before real users. |
| Swap service → Maker node | Fiber JSON-RPC on `127.0.0.1:8227` | Uses `node_info`, `new_invoice`, `send_payment`, `get_payment`, `get_invoice`, `parse_invoice`, `settle_invoice`, `cancel_invoice`, `list_channels`. Never expose this without auth: the docs warn that an open RPC lets callers control the node. Biscuit auth is required if it ever has to be exposed. |
| Browser Fiber node ↔ Maker node | Fiber P2P over WebSocket | Browser nodes can only dial `/ws/` or `/wss/` peers, and must use `/wss/` on HTTPS pages. Deployed: `/dns4/oppalix-fiber.felabs.dev/tcp/443/wss`, carried by the Cloudflare tunnel to the maker's port 8228 (D21). In development: `/ws/` on localhost. |
| Wallet ↔ Browser Fiber node | External funding | `openChannelWithExternalFunding` returns an unsigned funding transaction. The wallet signs only its own inputs, then `submitSignedFundingTx` sends it back. The transaction structure must not be changed. |
| Fiber nodes ↔ CKB | On-chain transactions | Channel open and close only |

## Swap flow (example: trader sells CKB, buys cWBTC)

This order follows the docs' Cross-Chain Hub, which does the same job as our maker: it receives one payment, pays out another on the same hash, and learns the secret from it. The trader's invoice comes first, so the maker can check it before the trader locks any funds. Implemented in `swap/cli/run-swap.ts`.

| # | Who | Step | RPC |
|---|---|---|---|
| 1 | Trader | Secret `P` (32 random bytes) and `H = sha256(P)` | — |
| 2 | Trader | Hold invoice for the cWBTC, `payment_hash = H`, `hash_algorithm = sha256`, final expiry 160 min, expiry 1 h. The browser trader creates an ordinary invoice instead, with `payment_preimage = P` and the same settings (D3) | `new_invoice` |
| 3 | Maker | Checks it: amount, cWBTC script, `H`, SHA-256, payee, final expiry at most 180 min, not about to expire | `parse_invoice` |
| 4 | Maker | Hold invoice for the CKB, same `H`, SHA-256, final expiry 13 h, expiry 17 h | `new_invoice` |
| 5 | Trader | Checks it the same way, then pays with `tlc_expiry_limit` 17 h 10 min. The maker's invoice → `Received` | `parse_invoice`, `send_payment` |
| 6 | Maker | Works out its deadline (the earlier of its invoice expiry and the incoming lock minus 3 h), pays the trader's invoice with `tlc_expiry_limit` = half the time left, then checks the real outgoing lock (unless the trader has already settled). The trader's invoice → `Received` | `list_channels`, `send_payment` |
| 7 | Trader | Settles with `P` and receives the cWBTC. The maker's payment → `Success`, carrying `P`. With the browser's ordinary invoice, its node does this by itself as soon as the cWBTC arrives | `settle_invoice`, `get_payment` |
| 8 | Maker | Checks `sha256(P) == H`, then settles and receives the CKB | `settle_invoice` |

**A sell (D28)** is the same 8 steps with the coins swapped: the trader's invoice in step 2 is for CKB, the maker's hold invoice in step 4 is for cWBTC (it carries cWBTC's type script), the trader pays cWBTC in step 5, and the maker pays CKB in step 6.

On Testnet a swap takes about **1.1 seconds** from step 1 to step 8 (both nodes on one Mac, direct channels). Through the service, 125 swaps started at once completed at **32 swaps per second**, median 2.3 s. At most about **90 payments can be in flight per channel** (P0-7; see PROJECT_STATE).

### If a swap stops part-way (P0-4)

Nobody can take both assets: the maker pays out only after the trader's CKB is held, and the trader can take the cWBTC only by revealing `P`, which lets the maker take the CKB. What's left is giving held funds back quickly. `npm run recover -- <H> [--watch]` is the maker's routine after a crash, modelled on the Cross-Chain Hub's order states:

| Maker's invoice | Maker's payment | Action |
|---|---|---|
| `Received` | `Success` (so its node has `P`) | Check `sha256(P) == H`, then settle |
| `Received` | none, or `Failed` with no outbound TLC left | Cancel: the CKB goes back to the trader at once |
| `Received` | `Created` / `Inflight` | Wait: the trader may still settle |
| `Open` | none | Cancel, so the invoice can't be paid later |
| `Paid`, `Cancelled`, `Expired` | matching | Done |
| anything else | | Alert: a state our order never produces |

Cancelling after `Failed` is safe because the docs define `Failed` as "no unresolved issued TLC" (Payment Lifecycle). The docs don't say whether the Cross-Chain Hub cancels its own incoming invoice in that case.

| # | Who stops, and when | Result on Testnet |
|---|---|---|
| A | Maker, after the trader settled (`STOP_AFTER=7`) | `recover` settled in 0.25 s; balances moved as in a normal swap |
| B | Maker, after the trader paid (`STOP_AFTER=5`) | `recover` cancelled; the trader's payment → `Failed (InvoiceCancelled)`, its CKB back at once |
| — | Maker, before the trader paid (`STOP_AFTER=4`) | `recover` cancelled the `Open` invoice |
| C | Trader, after the maker paid; never settles (`STOP_AFTER=6`) | 4 h later, 160 min before the maker's lock ended, the trader's node failed the cWBTC back (`ExpiryTooSoon`); `recover --watch` cancelled and the trader's CKB came back |
| D | A check fails before anyone settles | `run-swap.ts` cancels both invoices (P0-3 run 2) |

**Offline nodes.** A node only releases held payments while it runs. If the receiver of a held payment is offline when the lock is 160 min from ending, the payer's node force-closes the channel on-chain (v0.10.1 source, `force_close_expiring_offered_tlcs`). For a browser trader who closes the tab mid-swap, that means the maker force-closes the trader's cWBTC channel about 4 h later. With the browser's ordinary invoice (D3), the trader's node settles the moment the cWBTC arrives, so this only happens if the tab closes after paying the CKB and before the cWBTC arrives. In the P1-2 test that gap was 0.5 s.

### The swap service (P0-6)

`npm run service` runs the maker's side of every swap; `npm run trade` is a trader using it. The trader asks for a quote, creates its cWBTC invoice, and starts the swap with it. The service checks that invoice and returns the maker's CKB invoice (steps 3 and 4). From there, one loop per swap reads the maker's node every 250 ms and takes the next step:

| Maker's node shows | Service does |
|---|---|
| Invoice `Open`, inside the 60 s payment window | Waits |
| Invoice `Open`, window over | Cancels, so it can't be paid later |
| Invoice `Received`, nothing sent, inside the window | Checks the time left, logs `paying_out`, pays the trader's invoice (step 6) |
| Invoice `Received`, nothing sent, window over | Cancels: the trader's CKB goes back |
| `paying_out` logged, but no payment on the node | Alert, for a person: never pay twice |
| Anything after the payout | D14's rules: wait, settle after checking `sha256(P) == H`, or cancel |

Every action is logged (D16) before it's taken. On start, the service replays the log and restarts the loop for every unfinished swap, so a crash at any point resumes from the node's state.

| Live run on Testnet, 2026-12-11 | Result |
|---|---|
| Success, up to 10 CKB at Binance's price | 9.92306485 CKB for 32 cWBTC units in 1.1 s, balances exactly as quoted |
| Quote used after 31 s / below 1 CKB / no channels with that pubkey / unknown hash | 410 / 400 / 409 / 404 |
| The trader never pays | Cancelled when the 60 s window ended |
| Service stopped after creating its invoice, then restarted | Resumed the swap; the trader paid 25 s in, and it completed |
| Service stopped after paying out; the trader settled while it was down | On restart it saw `Success`, checked `P`, settled; completed |
| `send_payment` repeated on a completed hash | Refused by the node (`Payment session already exists`); nothing moved |

**Measured (P0-7).** One at a time, a swap through the service takes 0.8 to 1.1 s; 125 started at once completed at 32 swaps/s. Three findings:
- **About 90 payments in flight per channel.** A node's pathfinding lowers a channel's chance of success by a factor of 0.95 for each payment still pending over it, and skips the channel below 1% (v0.10.1 source, `graph.rs`). Past about 90, new payments fail at once with "no path found", before the 125 TLC limit. With 126 held together, 91 or 92 completed and the rest were cancelled safely. This cap is per channel, so it limits one trader's concurrent swaps, not the exchange's.
- **The maker's node settles a held invoice by itself** within 60 s once it has learned `P` from the trader (v0.10.1 source: `retry_hold_tlc_sets`, on the 60 s `CheckChannels` timer in `network.rs`). It's a backstop if the service is down after the trader settles, as long as the node runs.
- **Step 6's wait used to miss** a payment the trader settled quickly, blocking that swap for 60 s. Fixed: it now also stops once the payment has finished.

### The hash must be SHA-256 on both invoices

Fiber's default payment hash is **blake2b** (`ckb_hash`), not SHA-256. If the two invoices used different algorithms, the trader could settle the cWBTC invoice while the maker couldn't use the same `P` on its CKB invoice. Both invoices set `hash_algorithm: sha256`, and each side checks the other's. SHA-256 is also what Lightning needs later.

### Timing: how long each payment can stay locked

The danger is that the trader waits until the maker can no longer settle its CKB invoice, then settles the cWBTC anyway. So the maker's outgoing payment must end well before its own deadline. The docs' Cross-Chain Hub rule: **the outgoing lock may be at most half the time left on the incoming side.**

How long a payment stays locked isn't just the invoice's final expiry:
- **Privacy padding.** The payer's node adds a random padding of 1 to *n* times 4 hours (Fiber v0.10.1 source, `graph.rs`; not in the docs). It's bounded by the payment's `tlc_expiry_limit`, which defaults to 14 days. Our first runs without a limit measured locks of **5 to 7 days**. With a limit under final expiry + 8 h, the padding is exactly 4 h.
- **The receiver gives a held payment back 161 min before its lock ends, not at the invoice's expiry.** The Hold Invoice page says the hold ends at "the invoice's expiry time and the TLC's own expiry — whichever comes first". In v0.10.1 the invoice expiry stops applying once the payment has arrived (`network.rs`, `timeout_hold_tlc`). Our P0-4 probe confirmed it: 90 s after a 2-minute hold invoice expired, it was still `Received`, still held, and `settle_invoice` was accepted. The receiving node fails a held payment once its lock is less than 160 min + one 60 s check from ending (`channel.rs`, `maintain_expiring_received_tlcs`; 160 min is 2/3 of a 4 h epoch).
- So the **maker's deadline** is the earlier of its invoice expiry and the incoming lock minus a 3 h margin (161 min plus slack), and the outgoing cap is half of that.

| Payment | Final expiry | Padding | Lock | Released by the receiver after | Capped by |
|---|---|---|---|---|---|
| Trader → maker (CKB) | 13 h | 4 h | **17 h** | about 14 h 19 min | the trader's `tlc_expiry_limit` of 17 h 10 min |
| Maker → trader (cWBTC) | 160 min (the minimum) | 4 h | **6 h 40 min** | about 3 h 59 min | the maker's `tlc_expiry_limit`: half its 14 h deadline, 7 h |

Measured on Testnet: 1,020.0 and 400.0 minutes, a 840-minute maker deadline and a 419-minute cap, the same on every run.

What this means if a swap fails:
- If the maker doesn't run `recover`, the trader's CKB comes back after about 14 h 19 min.
- The trader can still settle the cWBTC until its own node releases it, about 4 h after the maker paid, even though its invoice expired after 1 h. A trader running a modified node could hold out until the lock ends, 6 h 40 min. The maker's deadline covers both, since it learns `P` at the latest by 6 h 40 min and can settle until 14 h.

## Channels and liquidity

- **CKB channel, trader → maker**, funded by the trader. The trader spends CKB through it.
- **cWBTC channel, maker → trader**, funded by the maker. The trader receives cWBTC through it.
- **Testnet sizes (P0-2):** the trader funds the CKB channel with 1,000 CKB, which leaves 900 CKB spendable. The maker auto-accepts and adds 100 CKB, exactly its reserve, so its spendable side starts at 0. The maker funds the cWBTC channel with 50 cWBTC, and the trader adds only its 185 CKB reserve.
- **Browser traders (D24, planned):** the trader opens the CKB channel with at least 200 CKB through external funding. Once it's ready, the maker opens a private cWBTC channel, capped per trader. The browser accepts with 0 cWBTC, paying the 185 CKB reserve from its own key, and names the wallet's lock as its shutdown script, so its funds go to the wallet when the channel closes (shown in P1-3 S1).
- **The accepting side always pays its reserve.** That holds even for one-way channels, whatever the docs say (P1-3 S1, v0.10.1 source).
- `list_channels` reports `local_balance` with the reserve already taken off. For example, the trader's CKB channel shows 900 CKB, not 1,000.
- Swaps in the other direction need the opposite balances. Liquidity is directional.
- **Reserves:** a standard V2 CKB channel reserves 100 CKB per side. A V2 cWBTC channel reserves 185 CKB per side. Neither reserve can be spent off-chain.
- **cWBTC setup:** cWBTC must be listed in `ckb.udt_whitelist` on **both** nodes. It has 8 decimals, and RPC amounts are raw integer units (`1000000000` = 10 cWBTC).
- **In-flight limit:** each channel accepts at most 125 in-flight payments by default (`max_tlc_number_in_flight`). This is set when the channel opens, and it caps how many swaps can run at once per channel.

## Deployment (P1-7)

Decided in P1-1 (D20, D21, D22), deployed 2026-12-13 to 2026-12-14 (D5, D33).

| Where | What runs there | Reachable from the internet |
|---|---|---|
| Trader's browser | The web app, a fiber-js node, and a CCC wallet such as JoyID | — |
| Cloudflare Pages, project `oppalix` (D33) | The web app's built files, rebuilt from `main` on each push, with the isolation headers from `web/public/_headers` | https://oppalix.felabs.dev |
| Cloudflare, tunnel `oppalix` (D21) | TLS, and the two published addresses | `oppalix-fiber.felabs.dev` (WSS) → the maker's port 8228, and `oppalix-api.felabs.dev` (HTTPS) → the swap service's port 8300, both on port 443 |
| Google Cloud free-trial VM `oppalix-maker`, `europe-west1` (D22) | In Docker with host networking: the maker `fnn` (`nervos/fiber:0.10.1`, config `nodes/server-maker/config.yml`) and the swap service (`node:24.10.0-slim`, `ALLOWED_ORIGIN=https://oppalix.felabs.dev`). `cloudflared` as a system service | No inbound ports apart from SSH. Traffic only arrives through the tunnel, which `cloudflared` opens outbound |
| Felix's Mac | The development maker and trader nodes | No |

Never published: the maker's RPC (`127.0.0.1:8227`, D8), its key and password, and the swap log (`~/Oppalix/data/swaps.log` on the VM).

The site's build reads the server maker's pubkey and address and the API's address from `web/.env.production` (D33). `npm run dev` keeps the Mac's maker and the `/api` proxy.

## Open questions

1. ~~**Browser access to the maker node.**~~ Decided: our own `/wss/` endpoint behind a Cloudflare tunnel (D21). Our `fnn` already listens for WebSocket on its P2P port (`/tcp/8228/ws`, from the startup log), so local development uses `/ws/`. Fiber's WSS guide (linked from Run a Node as "WSS Configuration") sets up `/wss/` with nginx; it's our fallback if the tunnel fails its P1-3 test.
2. ~~**Hold invoices in fiber-js.**~~ Checked in P1-2. fiber-js 0.10.1's typed API can't make or settle a hold invoice: the type requires a preimage, and there's no `settleInvoice`. 0.11.0-rc2 is the same. Its WASM build does export `settle_invoice`, which its public `invokeCommand` could reach. We don't need that: the browser trader uses an ordinary invoice (D3).
3. ~~**Swap service API format.**~~ Decided: JSON over HTTP on localhost (D18), with an append-only log file for storage (D16). For browsers it's published at `oppalix-api.felabs.dev` through the tunnel, which provides TLS (D21). CORS was added in P1-7 (D33); auth and rate limits are still to be added.
4. ~~**Email sign-in without custody.**~~ Removed for now by Felix, 2026-12-12: not part of the core flow (P1-4, O7).
5. **Public or private trader channels.** We open channels with `public: true`, as the docs' walkthroughs do. That announces each channel to the Testnet network. For real users, a private channel would reveal less about the trader. The docs only describe private channels together with trampoline routing or the Hosted LSP, not direct payments between two peers. This needs testing before we rely on it. Browser traders' cWBTC channels will be private (D24). P1-3 S1 opened and closed a private channel but sent no payment over it, so W5 checks a payment.

## Sources

- Hold invoices: https://www.fiber.world/docs/concept/payments/hold-invoice
- Invoice guide (expiry limits): https://www.fiber.world/docs/concept/payments/invoice-guide
- Docker node, ports and RPC exposure: https://www.fiber.world/docs/quick-start/run-a-node/docker
- fiber-js (WSS peers, cross-origin isolation): https://www.fiber.world/docs/quick-start/run-a-node/fiberjs
- fiber-js in a web app (build pipeline, isolation entry pages, `/wss/` rules): https://www.fiber.world/docs/build/sdk/wasm-node
- WSS for our own node (nginx; our fallback): https://github.com/nervosnetwork/fiber/blob/v0.10.1/docs/fiber-node-wss.md, linked from https://www.fiber.world/docs/quick-start/run-a-node
- External funding: https://www.fiber.world/docs/concept/channels/external-funding
- cWBTC, whitelist, reserves: https://www.fiber.world/docs/quick-start/transfer-stablecoin
- Channel RPC (`max_tlc_number_in_flight`): https://www.fiber.world/docs/api-reference/channels/channel
- Cross-Chain Hub (swap order, Expiry Cascade, Preimage Verification): https://www.fiber.world/docs/res/cross-chain-htlc
- Payment RPC (`send_payment`: `final_tlc_expiry_delta`, `tlc_expiry_limit`; `get_payment`; `list_payments`): https://www.fiber.world/docs/api-reference/payments/payment
- Invoice RPC (`new_invoice`, `parse_invoice`, `hash_algorithm`; no way to list invoices): https://www.fiber.world/docs/api-reference/payments/invoice
- Payment Lifecycle (`Failed` means no unresolved TLC): https://www.fiber.world/docs/concept/payments/payment-lifecycle
- Invoice creation isn't idempotent (fiber-checkout, community SDK): https://www.fiber.world/docs/build/community-sdk/fiber-checkout
- Outside Fiber, for storage, prices and the API (D16, D17, D18): Node's [file system](https://nodejs.org/docs/latest-v24.x/api/fs.html), [HTTP](https://nodejs.org/docs/latest-v24.x/api/http.html) and [SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html) docs, SQLite's [PRAGMA](https://www.sqlite.org/pragma.html) docs, and Binance's [Spot REST API](https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md)
- Outside Fiber, for deployment (D21, D22): Cloudflare's [published applications](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/) and [WebSockets](https://developers.cloudflare.com/network/websockets/) docs, Google Cloud's [free trial](https://docs.cloud.google.com/free/docs/free-cloud-features), and the CCC docs at [docs.nervos.org](https://docs.nervos.org/docs/integrate-wallets/ccc-wallet) (D20)
- Not in the docs, read from Fiber's source at tag v0.10.1 (`crates/fiber-lib/src/fiber/`):
  - the privacy padding on locks: `graph.rs`, `rand_tlc_expiry_delta`;
  - a received hold no longer expires with its invoice: `network.rs`, `timeout_hold_tlc` and `settle_invoice`;
  - the receiver fails a held payment 160 min + 60 s before its lock ends: `channel.rs`, `maintain_expiring_received_tlcs`;
  - the payer force-closes at 160 min: `channel.rs`, `force_close_expiring_offered_tlcs`;
  - 160 min = 2/3 of a 4 h epoch: `config.rs`, `MIN_TLC_EXPIRY_DELTA`.
  Where the source and the docs disagree, we follow what the source and our probes show, and keep the stricter rule where it costs nothing.
