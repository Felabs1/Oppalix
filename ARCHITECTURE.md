# Architecture

> **Status: early build.** Implemented so far: the two Testnet nodes, their channels, and the swap protocol as a script (`swap/`). The swap service, the web app and Lightning are still planned. The design follows the Fiber v0.10.1 docs; sources are listed at the end.

## Overview

```
+--------------------------+    HTTP API (planned)    +--------------------------+
|  Trader web app          | -----------------------> |  Swap service            |
|  - CKB wallet (CCC)      |                          |  - quote engine          |
|  - Fiber node in the     |                          |  - swap state machine    |
|    browser (fiber-js)    |                          |  - Fiber RPC client      |
+------------+-------------+                          |  - store, HTTP API       |
             |                                        +------------+-------------+
             | Fiber P2P over WSS                                  | Fiber JSON-RPC
             | (direct, or multi-hop                               | 127.0.0.1:8227
             |  through public nodes)                              v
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
- Fiber's native node `fnn` v0.10.1. Locally it runs as the native binary; a server deployment will use Docker (decision D5).
- It holds Oppalix's liquidity: CKB channels and cWBTC channels with traders.
- JSON-RPC listens on `127.0.0.1:8227` only. P2P uses port `8228`, for both plain TCP and WebSocket (`/tcp/8228/ws`), as its startup log shows.
- Folder: `nodes/maker/`. Only `config.yml` is in git; the encrypted key, database and backups stay local.

### 2. Swap service (our backend)

| Module | Job |
|---|---|
| Quote engine | Prices a requested swap from Binance's BTC and CKB prices (D17) and returns a quote with an expiry time |
| Swap state machine | Runs each swap step by step, records every step, and is safe to retry after a crash or timeout |
| Fiber RPC client | Calls the maker node's JSON-RPC |
| Store | Keeps quotes and swap state in an append-only log file: each action is written before it happens, and the file is replayed on start (D16) |
| HTTP API | Lets the trader app ask for quotes and follow swap status |

It will be written in TypeScript (decision D11). The swap protocol already exists as a script, and the service will reuse its modules:

| File | Layer | Job |
|---|---|---|
| `swap/run-swap.ts` | Entry point | Runs one full swap between the local nodes by calling the trader's and the maker's steps in order, and prints them. `STOP_AFTER=4…7` stops it after that step, like a crash |
| `swap/recover.ts` | Entry point | The maker's routine after a crash: reads its node, then settles, cancels or waits |
| `swap/status.ts` | Entry point | One line showing where a swap stands on both nodes; read-only |
| `swap/maker.ts` | Role | The maker's steps 3, 4, 6 and 8, each returning what it learned. The swap service (P0-6) builds on these |
| `swap/trader.ts` | Role | The trader's steps 2, 5 and 7. The browser app will do them through fiber-js |
| `swap/fiber.ts` | Data access | The two nodes; invoice and payment queries ("not found" becomes `null`); settle, cancel and the waits |
| `swap/channels.ts` | Data access | Channel queries: the CKB/cWBTC channel pair, finding a swap's TLC |
| `swap/rpc.ts` | Transport | JSON-RPC client. Throws on every error, so a failed call never looks like an empty result |
| `swap/checks.ts` | Logic | What each side checks before acting: the other side's invoice, the learned secret |
| `swap/timing.ts` | Logic | Lock times: our settings (D13), the maker's deadline, the half-time cap |
| `swap/recovery.ts` | Logic | What the maker does after a crash (`recoveryAction`) |
| `swap/asset.ts`, `format.ts`, `hex.ts` | Logic | cWBTC's script and 8-decimal units; amounts and minutes for people; RPC hex |
| `swap/*.test.ts` | Tests | One file per logic module, with real `parse_invoice` output as fixtures |

Imports flow one way: entry points → roles → data access → transport, and every layer may use the logic modules. The logic modules never call a node, so they're tested without one.

### 3. Trader app
- A web app that connects a CKB wallet through CCC (for example JoyID).
- It runs a Fiber node inside the browser with `@nervosnetwork/fiber-js`.
- It opens channels with **external funding**, so the wallet keeps its key.
- **Proposed: email sign-in** for users who don't have a crypto wallet, to make onboarding easier. Neither the Fiber docs nor the Nervos docs cover email sign-in. The closest documented option is the community SDK fiber-pay, whose browser credentials are backed by passkeys or passwords. See open question 4 and decision O7.
- For early testing, the trader is a second native `fnn` node in `nodes/trader/`. It uses P2P `127.0.0.1:8238` and RPC `127.0.0.1:8237`, and is driven by scripts.

### 4. CKB Testnet
Used only for channel funding and channel closing transactions. Trades themselves never touch the chain.

### 5. Later: Lightning leg
Fiber's Cross-Chain Hub (CCH) plus an LND node. The docs describe CCH as a prototype, and it uses a wrapped BTC token on CKB.

## How the components communicate

| From → To | Channel | Notes |
|---|---|---|
| Trader app → Swap service | HTTP (planned, format not decided) | Quote requests and swap status |
| Swap service → Maker node | Fiber JSON-RPC on `127.0.0.1:8227` | Uses `new_invoice`, `send_payment`, `get_payment`, `get_invoice`, `parse_invoice`, `settle_invoice`, `cancel_invoice`, `list_channels`. Never expose this without auth: the docs warn that an open RPC lets callers control the node. Biscuit auth is required if it ever has to be exposed. |
| Browser Fiber node ↔ Maker node | Fiber P2P | Browser nodes can only dial `/ws/` or `/wss/` peers, and must use `/wss/` on HTTPS pages. See the open questions below. |
| Wallet ↔ Browser Fiber node | External funding | `openChannelWithExternalFunding` returns an unsigned funding transaction. The wallet signs only its own inputs, then `submitSignedFundingTx` sends it back. The transaction structure must not be changed. |
| Fiber nodes ↔ CKB | On-chain transactions | Channel open and close only |

## Swap flow (example: trader sells CKB, buys cWBTC)

This order follows the docs' Cross-Chain Hub, which does the same job as our maker: it receives one payment, pays out another on the same hash, and learns the secret from it. The trader's invoice comes first, so the maker can check it before the trader locks any funds. Implemented in `swap/run-swap.ts`.

| # | Who | Step | RPC |
|---|---|---|---|
| 1 | Trader | Secret `P` (32 random bytes) and `H = sha256(P)` | — |
| 2 | Trader | Hold invoice for the cWBTC, `payment_hash = H`, `hash_algorithm = sha256`, final expiry 160 min, expiry 1 h | `new_invoice` |
| 3 | Maker | Checks it: amount, cWBTC script, `H`, SHA-256, payee, final expiry at most 180 min, not about to expire | `parse_invoice` |
| 4 | Maker | Hold invoice for the CKB, same `H`, SHA-256, final expiry 13 h, expiry 17 h | `new_invoice` |
| 5 | Trader | Checks it the same way, then pays with `tlc_expiry_limit` 17 h 10 min. The maker's invoice → `Received` | `parse_invoice`, `send_payment` |
| 6 | Maker | Works out its deadline (the earlier of its invoice expiry and the incoming lock minus 3 h), pays the trader's invoice with `tlc_expiry_limit` = half the time left, then checks the real outgoing lock. The trader's invoice → `Received` | `list_channels`, `send_payment` |
| 7 | Trader | Settles with `P` and receives the cWBTC. The maker's payment → `Success`, carrying `P` | `settle_invoice`, `get_payment` |
| 8 | Maker | Checks `sha256(P) == H`, then settles and receives the CKB | `settle_invoice` |

On Testnet a swap takes about **1.1 seconds** from step 1 to step 8 (both nodes on one Mac, direct channels).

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
| C | Trader, after the maker paid; never settles (`STOP_AFTER=6`) | Running: see PROJECT_STATE |
| D | A check fails before anyone settles | `run-swap.ts` cancels both invoices (P0-3 run 2) |

**Offline nodes.** A node only releases held payments while it runs. If the receiver of a held payment is offline when the lock is 160 min from ending, the payer's node force-closes the channel on-chain (v0.10.1 source, `force_close_expiring_offered_tlcs`). For a browser trader who closes the tab mid-swap, that means the maker force-closes the trader's cWBTC channel about 4 h later.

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
- `list_channels` reports `local_balance` with the reserve already taken off. For example, the trader's CKB channel shows 900 CKB, not 1,000.
- Swaps in the other direction need the opposite balances. Liquidity is directional.
- **Reserves:** a standard V2 CKB channel reserves 100 CKB per side. A V2 cWBTC channel reserves 185 CKB per side. Neither reserve can be spent off-chain.
- **cWBTC setup:** cWBTC must be listed in `ckb.udt_whitelist` on **both** nodes. It has 8 decimals, and RPC amounts are raw integer units (`1000000000` = 10 cWBTC).
- **In-flight limit:** each channel accepts at most 125 in-flight payments by default (`max_tlc_number_in_flight`). This is set when the channel opens, and it caps how many swaps can run at once per channel.

## Open questions

1. **Browser access to the maker node.** Browser traders need a `/ws/` or `/wss/` address for our maker node. Update 2026-12-10: our `fnn` already listens for WebSocket on its P2P port (`/tcp/8228/ws`, from the startup log), which is enough for local development over `/ws/`. HTTPS pages need `/wss/`, which means TLS in front of that port. The docs show public nodes on `tcp/443/wss` but don't explain how to set that up. The fallback is for the browser node to connect to a public Testnet node (bottle or bracer) and reach the maker through multi-hop routing.
2. **Hold invoices in fiber-js.** The docs show `settleInvoice` in fiber-js, but they also warn that if the SDK's pinned invoice type requires a preimage, you should use the native JSON-RPC hold-invoice request. This needs checking in fiber-js v0.10.1.
3. **Swap service API format.** Not decided yet (P0-6). Storage is decided: an append-only log file (D16).
4. **Email sign-in without custody.** Email sign-in must not give Oppalix control of users' keys; otherwise Oppalix becomes the custodial exchange it's meant to replace. Who holds the key behind an email login, and how the user recovers it, needs research outside the docs.
5. **Public or private trader channels.** We open channels with `public: true`, as the docs' walkthroughs do. That announces each channel to the Testnet network. For real users, a private channel would reveal less about the trader. The docs only describe private channels together with trampoline routing or the Hosted LSP, not direct payments between two peers. This needs testing before we rely on it.

## Sources

- Hold invoices: https://www.fiber.world/docs/concept/payments/hold-invoice
- Invoice guide (expiry limits): https://www.fiber.world/docs/concept/payments/invoice-guide
- Docker node, ports and RPC exposure: https://www.fiber.world/docs/quick-start/run-a-node/docker
- fiber-js (WSS peers, cross-origin isolation): https://www.fiber.world/docs/quick-start/run-a-node/fiberjs
- External funding: https://www.fiber.world/docs/concept/channels/external-funding
- cWBTC, whitelist, reserves: https://www.fiber.world/docs/quick-start/transfer-stablecoin
- Channel RPC (`max_tlc_number_in_flight`): https://www.fiber.world/docs/api-reference/channels/channel
- Cross-Chain Hub (swap order, Expiry Cascade, Preimage Verification): https://www.fiber.world/docs/res/cross-chain-htlc
- Payment RPC (`send_payment`: `final_tlc_expiry_delta`, `tlc_expiry_limit`; `get_payment`; `list_payments`): https://www.fiber.world/docs/api-reference/payments/payment
- Invoice RPC (`new_invoice`, `parse_invoice`, `hash_algorithm`; no way to list invoices): https://www.fiber.world/docs/api-reference/payments/invoice
- Payment Lifecycle (`Failed` means no unresolved TLC): https://www.fiber.world/docs/concept/payments/payment-lifecycle
- Outside Fiber, for storage and prices (D16, D17): Node's [file system](https://nodejs.org/docs/latest-v24.x/api/fs.html) and [SQLite](https://nodejs.org/docs/latest-v24.x/api/sqlite.html) docs, SQLite's [PRAGMA](https://www.sqlite.org/pragma.html) docs, and Binance's [Spot REST API](https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md)
- Not in the docs, read from Fiber's source at tag v0.10.1 (`crates/fiber-lib/src/fiber/`):
  - the privacy padding on locks: `graph.rs`, `rand_tlc_expiry_delta`;
  - a received hold no longer expires with its invoice: `network.rs`, `timeout_hold_tlc` and `settle_invoice`;
  - the receiver fails a held payment 160 min + 60 s before its lock ends: `channel.rs`, `maintain_expiring_received_tlcs`;
  - the payer force-closes at 160 min: `channel.rs`, `force_close_expiring_offered_tlcs`;
  - 160 min = 2/3 of a 4 h epoch: `config.rs`, `MIN_TLC_EXPIRY_DELTA`.
  Where the source and the docs disagree, we follow what the source and our probes show, and keep the stricter rule where it costs nothing.
