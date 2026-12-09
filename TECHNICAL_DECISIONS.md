# Technical decisions

Each entry gives the decision, why we made it, and the doc it's based on. Entries under **Open decisions** haven't been made yet.

## Decided

### D1. Build on Fiber Network
- **Why:** Fiber payment channels let two parties trade off-chain many times and settle only the final balance on CKB. Trades skip block waits and per-trade fees. Fiber also supports token channels, multi-hop routing, hold invoices, and a bridge to Lightning.
- **Source:** https://www.fiber.world/docs

### D2. CKB Testnet only during the hackathon
- **Why:** Fiber's docs say stablecoin experiments "are currently recommended on Testnet only" and that Fiber "is still in the early stages of active development". On Testnet, no real money is at risk.
- **Sources:** https://www.fiber.world/docs/quick-start/transfer-stablecoin, https://www.fiber.world/docs/res/high-level

### D3. Atomic swaps with two hold invoices that share one payment hash
- **Why:** This is the pattern Fiber documents for atomic swaps. Each side's payment is held until the secret is revealed, so neither side can take both assets, and no custodian is needed.
- **Source:** https://www.fiber.world/docs/concept/payments/hold-invoice

### D4. The trader generates the secret
- **Why:** The trader settles first and receives the asset they bought. Settling reveals the secret to the maker, so the maker can always claim its side.
- **Trade-off:** Until expiry, the trader can choose whether to complete the swap. That's a free option against the maker. The final-hop TLC expiry is at least about 160 minutes. We limit the risk with short quote windows, spreads and per-trader limits.
- **Source:** https://www.fiber.world/docs/concept/payments/invoice-guide

### D5. Fiber nodes: `fnn` v0.10.1, version pinned. Native binary locally, Docker on a server
- **Why:** v0.10.1 is the release the docs cover. The docs recommend pinning a version tag to avoid unexpected upgrades. Neither option needs a Rust toolchain.
- **Changed 2026-12-10 (task P0-1):** for local development we run the native binary, not Docker.
  - Fiber's own two-node cWBTC walkthrough uses the native binary on an Apple Silicon Mac, so we follow the docs step by step.
  - With the native binary, each node's RPC stays on `127.0.0.1`, as the template ships. With Docker, two nodes need container networking, and RPC has to listen on `0.0.0.0` inside each container, which the docs warn about.
  - Docker remains the plan for deploying the maker to a server.
- **How it's set up:**
  - `scripts/install-fnn.sh` downloads the official release into `bin/`.
  - Each node's `config.yml` is committed, because it holds no secrets and every setting stays reviewable.
  - Keys, node databases, backups and binaries are git-ignored (`nodes/*/*` except `config.yml`, and `bin/`).
- **Sources:** https://www.fiber.world/docs/quick-start/transfer-stablecoin, https://www.fiber.world/docs/quick-start/run-a-node/docker

### D6. cWBTC is the first token
- **Why:** It's the Testnet token used in Fiber's own tutorials. It has a faucet, and the public Testnet nodes accept channels of 10 cWBTC.
- **Source:** https://www.fiber.world/docs/quick-start/transfer-stablecoin

### D7. Browser trader app: fiber-js plus a CCC wallet with external funding
- **Why:** Traders install nothing. The docs advise using an external wallet such as JoyID, not handing the wallet key to the browser node. External funding lets the wallet sign the channel funding transaction.
- **Sources:** https://www.fiber.world/docs/quick-start/run-a-node/fiberjs, https://www.fiber.world/docs/concept/channels/external-funding

### D8. The swap service reaches the maker node's RPC on localhost only
- **Why:** The docs warn that an exposed RPC lets remote callers open channels and send payments. If it ever has to be exposed, use v0.10.1 RPC authentication (Biscuit).
- **Source:** https://www.fiber.world/docs/quick-start/run-a-node/docker

### D9. Lightning comes later, through Fiber's Cross-Chain Hub, on Testnet
- **Why:** The Cross-Chain Hub provides atomic swaps with Lightning. The docs call it a prototype ("prototype verification stage"), and it uses a wrapped BTC token on CKB, so it isn't part of the first version.
- **Sources:** https://www.fiber.world/docs/res/cross-chain-htlc, https://www.fiber.world/docs/res/high-level

### D10. Publish measured throughput, not claimed throughput
- **Why:** The docs give no trades-per-second figure. The only timing they give is "roughly 300-500 ms" per transaction with both nodes on one machine. We'll measure our own numbers on Testnet.
- **Source:** https://www.fiber.world/docs/build/gaming/simple-game

## Open decisions

| # | Decision | Options | Notes |
|---|---|---|---|
| O1 | Swap service language | TypeScript or Rust | TypeScript matches fiber-js and CCC in the web app; Rust matches `fnn` |
| O2 | Web app framework and build tool | Vite, Next.js, Webpack 5 or similar | Must serve the cross-origin isolation headers that fiber-js needs |
| O3 | Swap service storage | Not decided | Must survive restarts mid-swap |
| O4 | Price source for quotes | Not decided | |
| O5 | How browser traders reach the maker | Our own `/wss/` endpoint, or multi-hop through a public node | See [ARCHITECTURE.md](ARCHITECTURE.md) open question 1 |
| O6 | `store_sync_writes` on the maker node | On or off | On protects recent channel writes after a crash, but lowers throughput |
| O7 | Email sign-in (proposal) | Not decided; needs research | Goal: easier onboarding for users without a wallet. Not covered by the Fiber or Nervos docs. Constraint: users must keep control of their keys, or Oppalix becomes custodial. The documented no-seed-phrase options are passkeys and passwords ([fiber-pay](https://www.fiber.world/docs/build/community-sdk/fiber-pay), community-maintained; v0.3.1 declares Fiber JS 0.9.x) |
