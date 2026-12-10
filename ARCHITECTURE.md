# Architecture

> **Status: planned.** Nothing below is implemented yet. The design follows the Fiber v0.10.1 docs; sources are listed at the end.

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
| Quote engine | Prices a requested swap and returns a quote with an expiry time |
| Swap state machine | Runs each swap step by step, records every step, and is safe to retry after a crash or timeout |
| Fiber RPC client | Calls the maker node's JSON-RPC |
| Store | Keeps quotes and swap state |
| HTTP API | Lets the trader app ask for quotes and follow swap status |

The language for this service is still open; see [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md).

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

1. The trader asks the swap service for a quote: price, size and expiry.
2. The trader generates a secret `P` and its hash `H = sha256(P)`.
3. The maker node creates a **hold invoice** for the CKB amount, with `payment_hash = H` and no preimage. The trader pays it. The maker's invoice moves to `Received`, but the maker can't claim it without `P`.
4. The trader creates a **hold invoice** for the cWBTC amount with the same `H`. The swap service checks it with `parse_invoice` (amount, asset, expiry), and then the maker pays it. The trader's invoice moves to `Received`.
5. The trader calls `settle_invoice(H, P)` and receives the cWBTC. The maker's payment succeeds, and `get_payment` returns `payment_preimage`, which is `P`.
6. The maker calls `settle_invoice(H, P)` on its CKB invoice, which becomes `Paid`.

**If either side stops**, the receiver calls `cancel_invoice` or the hold times out. Either way, the held payments are released back to their senders, so no one ends up with both assets.

**Timing rule:** the maker's CKB invoice must stay valid longer than the maker's outgoing cWBTC payment can stay pending. That way the maker can always settle after learning `P`.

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
3. **Swap service API format and storage.** Not decided yet.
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
- Cross-Chain Hub: https://www.fiber.world/docs/res/cross-chain-htlc
