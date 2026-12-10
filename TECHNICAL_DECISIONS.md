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
- **Trade-off:** Until the maker's payment expires, the trader can choose whether to complete the swap. That's a free option against the maker. The trader's 1 h invoice expiry doesn't end this: in v0.10.1 a hold invoice that has received its payment can still be settled after it expires (P0-4 probe). An honest trader's node releases the payment after about **4 h**, and a modified node could wait until the lock ends: **6 h 40 min** with our settings (160 min final expiry + Fiber's 4 h privacy padding; see D13). We limit the risk with short quote windows, spreads and per-trader limits.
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

### D11. TypeScript for the swap code (resolves O1)
- **Why:** The swap service will reuse the P0-3 modules (`swap/rpc.ts`, `swap/checks.ts`). The web app uses fiber-js and CCC, which are TypeScript too.
- **How:** Node 24 runs `.ts` files directly by stripping the types, so there's no build step. No runtime dependencies: `fetch`, `crypto` and the test runner are built into Node. Two dev-only dependencies, pinned exactly: `typescript` 7.0.2 (`tsc --noEmit`, type checking only) and `@types/node` 24.19.4.
- **Decided:** 2026-12-10, by Felix, during P0-3.

### D12. SHA-256 payment hashes, set explicitly on both invoices
- **Why:** Fiber's default is blake2b (`ckb_hash`). If the two invoices used different algorithms, the trader could settle one side and the maker couldn't settle the other. Each side's check rejects an invoice that isn't SHA-256. Lightning, through the Cross-Chain Hub, also requires SHA-256.
- **Sources:** https://www.fiber.world/docs/concept/payments/invoice-guide, https://www.fiber.world/docs/res/cross-chain-htlc

### D13. Lock times: 13 h / 160 min final expiry, every payment capped with `tlc_expiry_limit`
- **Why:** The docs' Cross-Chain Hub rule is that the outgoing lock is at most half the time left on the incoming side. Fiber adds a random privacy padding of at least 4 h to every lock, up to 14 days in total by default. We found this in its source, not the docs, after measuring 5 to 7 day locks. So both payers cap their locks.
- **The maker's deadline:** the receiving node gives a held payment back 161 min before its lock ends, and in v0.10.1 the invoice expiry no longer applies once a payment has arrived (source, confirmed by the P0-4 probe). So the deadline is the incoming lock minus a **3 h margin**, or the invoice expiry if that's earlier (the docs' rule, kept because it costs nothing).
- **Numbers:**
  - The trader's CKB payment is locked for 17 h (13 h + 4 h). The maker's deadline is 14 h.
  - The maker's cWBTC payment is locked for 6 h 40 min (160 min + 4 h), capped at half the maker's deadline (7 h).
  - Both were measured on Testnet and repeat exactly.
- **Changed in P0-4:** from 12 h / 16 h. With the release margin, 12 h left the maker 390 min of half-time against the 400 min it needs.
- **Trade-off:** if a swap fails and the maker doesn't cancel, the trader's CKB comes back after about 14 h 19 min, with 17 h the worst case. That's the minimum that satisfies the half rule, with 20 min to spare.
- **Sources:**
  - https://www.fiber.world/docs/res/cross-chain-htlc
  - https://www.fiber.world/docs/api-reference/payments/payment
  - Fiber v0.10.1 source: `graph.rs` (`rand_tlc_expiry_delta`); `network.rs` (`timeout_hold_tlc`); `channel.rs` (`maintain_expiring_received_tlcs`); `config.rs` (`MIN_TLC_EXPIRY_DELTA`)

### D14. After a crash, the maker settles, cancels or waits, decided from its own node's state
- **Why:** A swap can stop at any step. The maker's node records everything needed: its invoice status, its outgoing payment's status, and the secret `P` if that payment succeeded. `recoveryAction` (`swap/recovery.ts`) maps that state to one action, as the docs' Cross-Chain Hub does with its order states.
- **Rules:**
  - Settle only after checking `sha256(P) == H`.
  - Cancel only if the maker never paid out, or its payment is `Failed` and no outbound TLC with `H` is left. The docs define `Failed` as "no unresolved issued TLC".
  - Never act on a state our swap order can't produce; alert instead.
- **Trade-off:** `recover` must not run while a swap process is still working on the same hash. P0-6's state machine replaces that manual rule.
- **Sources:**
  - https://www.fiber.world/docs/res/cross-chain-htlc
  - https://www.fiber.world/docs/concept/payments/payment-lifecycle
- **Decided:** 2026-12-10, during P0-4.

### D15. Code layout and checks: one job per file, Biome for format and lint
- **Layout:** files are grouped by layer (ARCHITECTURE.md, "Swap service"):
  - entry points (`run-swap`, `recover`, `status`) call the roles;
  - roles (`maker`, `trader`) do one swap step per function and print nothing;
  - data access (`fiber`, `channels`) wraps the node calls;
  - `rpc` is the transport;
  - logic (`checks`, `timing`, `recovery`, `asset`, `format`, `hex`) is pure and tested without a node.
- **Size rule:** a code file over 150 lines is reviewed for parts that can become reusable modules, split only along real responsibilities. Accepted exception: `run-swap.ts` (about 200 lines, mostly the printed 8-step walkthrough), kept whole on 2026-12-10. Revisit in P0-7, which needs the same step sequence without printing.
- **Checks:**
  - `npm run typecheck` runs `tsc` with `strict`, `noUnusedLocals` and `noUnusedParameters`.
  - `npm run lint` runs Biome 2.6.10 (`biome check`: format, recommended lint rules, import order); `npm run lint:fix` applies its safe fixes.
  - `npm test` runs the tests.
- **Biome:** one dev-only dependency, pinned exactly as its docs recommend. It replaces ESLint plus Prettier, which would mean several packages and configs. It checks `swap/**/*.ts` and the root JSON files; the hand-written Markdown docs are left out.
- **Sources:** https://biomejs.dev/guides/getting-started/
- **Decided:** 2026-12-10, by Felix, during P0-4.

## Open decisions

| # | Decision | Options | Notes |
|---|---|---|---|
| ~~O1~~ | ~~Swap service language~~ | Decided: TypeScript (D11) | |
| O2 | Web app framework and build tool | Vite, Next.js, Webpack 5 or similar | Must serve the cross-origin isolation headers that fiber-js needs |
| O3 | Swap service storage | Not decided | Must survive restarts mid-swap |
| O4 | Price source for quotes | Not decided | |
| O5 | How browser traders reach the maker | Our own `/wss/` endpoint, or multi-hop through a public node | See [ARCHITECTURE.md](ARCHITECTURE.md) open question 1 |
| O6 | `store_sync_writes` on the maker node | On or off | On protects recent channel writes after a crash, but lowers throughput |
| O7 | Email sign-in (proposal) | Not decided; needs research | Goal: easier onboarding for users without a wallet. Not covered by the Fiber or Nervos docs. Constraint: users must keep control of their keys, or Oppalix becomes custodial. The documented no-seed-phrase options are passkeys and passwords ([fiber-pay](https://www.fiber.world/docs/build/community-sdk/fiber-pay), community-maintained; v0.3.1 declares Fiber JS 0.9.x) |
