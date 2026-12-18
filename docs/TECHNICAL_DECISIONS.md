# Technical decisions

Each entry gives the decision, why we made it, and the doc it's based on. Entries under **Open decisions** haven't been made yet.

## Decided

### D1. Build on Fiber Network
- **Why:** Fiber payment channels let two parties trade off-chain many times and settle only the final balance on CKB. Trades skip block waits and per-trade fees. Fiber also supports token channels, multi-hop routing, hold invoices, and a bridge to Lightning.
- **Source:** https://www.fiber.world/docs

### D2. CKB Testnet only during the hackathon
- **Why:** Fiber's docs say stablecoin experiments "are currently recommended on Testnet only" and that Fiber "is still in the early stages of active development". On Testnet, no real money is at risk.
- **Sources:** https://www.fiber.world/docs/quick-start/transfer-stablecoin, https://www.fiber.world/docs/res/high-level

### D3. Atomic swaps: two invoices that share one payment hash, the maker's a hold invoice
- **Why:** This is the pattern Fiber documents for atomic swaps. Each side's payment is held until the secret is revealed, so neither side can take both assets, and no custodian is needed.
- **Changed 2026-12-11 (P1-2):** the browser trader's cWBTC invoice is an ordinary invoice created with `P`. Only the maker, which doesn't know `P`, needs a hold invoice.
  - **Why:** fiber-js 0.10.1 can't make a hold invoice through its typed API. `newInvoice`'s type requires `payment_preimage`, and there's no `settleInvoice` method. An ordinary invoice is the typed path the docs' own example uses.
  - **Still atomic:** the trader's node reveals `P` only when a payment arrives that meets the invoice. Fiber checks the channel's token, the amount, the hash algorithm, that the lock isn't too short and that the invoice is still open before settling. A cancelled ordinary invoice refuses payments.
  - **Verified on Testnet:** one swap ran through the swap service with an ordinary trader invoice. The trader never called `settle_invoice`. Its invoice went `Open` → `Paid`, the maker settled with the revealed `P`, the swap completed in 0.84 s, balances moved by exactly the quote, and no TLC was left. An unused ordinary invoice can still be cancelled.
  - The command-line trader (`swap/protocol/trader.ts`) keeps its hold invoice. Tests can then still play a trader who delays or never settles (P0-4 scenario C), which a modified browser client could do too.
- **Sources:**
  - https://www.fiber.world/docs/concept/payments/hold-invoice
  - https://www.fiber.world/docs/build/sdk/js ("Receive a Payment": an ordinary invoice settles automatically)
  - Not in the docs, read from source at tag v0.10.1:
    - `fiber-js/src/index.ts` and `fiber-js/src/types/invoice.ts`: no `settleInvoice`, and `payment_preimage` required;
    - `crates/fiber-lib/src/fiber/channel.rs`: the final-hop checks;
    - `crates/fiber-lib/src/utils/payment.rs`: `is_invoice_fulfilled`.

### D4. The trader generates the secret
- **Why:** The trader settles first and receives the asset they bought. Settling reveals the secret to the maker, so the maker can always claim its side.
- **Trade-off:** Until the maker's payment expires, the trader can choose whether to complete the swap. That's a free option against the maker. The trader's 1 h invoice expiry doesn't end this: in v0.10.1 a hold invoice that has received its payment can still be settled after it expires (P0-4 probe). An honest trader's node releases the payment after about **4 h**, and a modified node could wait until the lock ends: **6 h 40 min** with our settings (160 min final expiry + Fiber's 4 h privacy padding; see D13). We limit the risk with short quote windows, spreads and per-trader limits.
  - **Since P1-2:** the browser trader's ordinary invoice (D3) settles as soon as the cWBTC arrives, so an honest browser trader can't delay. The maker can't tell an ordinary invoice from a hold invoice, though, so a modified client can still delay, and the 6 h 40 min worst case stands.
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
- **On the server (P1-7, 2026-12-13):** Docker, image `nervos/fiber:0.10.1`, with Docker's host networking.
  - The config is `nodes/server-maker/config.yml`: the Mac maker's, with `store_sync_writes` on (O6), the announced address `/dns4/oppalix-fiber.felabs.dev/tcp/443/wss` (D21), and the RPC on `127.0.0.1:8227`.
  - The container restarts unless stopped, reads the key password from an env file, keeps its data in `~/fiber-node`, and has log size limits.
  - **Why host networking:** with Docker's own network, the RPC must listen on `0.0.0.0` to be reached from outside the container. Fiber v0.10.1 refuses to start with a public RPC address unless `rpc.biscuit_public_key` is set, and it counts `0.0.0.0` as public. Our first start did exactly that and restarted in a loop. With host networking, the RPC stays on `127.0.0.1`, as on the Mac, and the swap service on the same server reaches it there (D8).
  - **Doc gap:** Fiber's Docker page says to set the RPC to `0.0.0.0:8227` and doesn't mention this rule. The config reference and the source (`is_public_addr` in `crates/fiber-lib/src/rpc/mod.rs`, v0.10.1) have it.
  - Decided by Felix ("Host networking"), 2026-12-13.
- **Sources:** https://www.fiber.world/docs/quick-start/transfer-stablecoin, https://www.fiber.world/docs/quick-start/run-a-node/docker, https://www.fiber.world/docs/operate/config-reference

### D6. cWBTC is the first token
- **Why:** It's the Testnet token used in Fiber's own tutorials. It has a faucet, and the public Testnet nodes accept channels of 10 cWBTC.
- **Source:** https://www.fiber.world/docs/quick-start/transfer-stablecoin

### D7. Browser trader app: fiber-js plus a CCC wallet with external funding
- **Why:** Traders install nothing. The docs advise using an external wallet such as JoyID, not handing the wallet key to the browser node. External funding lets the wallet sign the channel funding transaction.
- **One exception since P1-3 (D24):** the 185 CKB reserve for the trader's cWBTC channel comes from the browser node's own CKB key, which the wallet tops up.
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
- **Why:** The swap service will reuse the P0-3 modules (now `swap/fiber/rpc.ts`, `swap/protocol/checks.ts`). The web app uses fiber-js and CCC, which are TypeScript too.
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
- **Why:** A swap can stop at any step. The maker's node records everything needed: its invoice status, its outgoing payment's status, and the secret `P` if that payment succeeded. `recoveryAction` (`swap/maker/recovery.ts`, moved from `swap/protocol/` on 2026-12-12) maps that state to one action, as the docs' Cross-Chain Hub does with its order states.
- **Rules:**
  - Settle only after checking `sha256(P) == H`.
  - Cancel only if the maker never paid out, or its payment is `Failed` and no outbound TLC with `H` is left. The docs define `Failed` as "no unresolved issued TLC".
  - Never act on a state our swap order can't produce; alert instead.
- **Trade-off:** `recover` must not run while anything else is working on the same hash. The swap service (D18) applies these rules itself, with one loop per hash, and resumes its own swaps when it starts. `recover` stays for swaps run by `run-swap.ts`, and must not be run on a hash the service is driving.
- **Sources:**
  - https://www.fiber.world/docs/res/cross-chain-htlc
  - https://www.fiber.world/docs/concept/payments/payment-lifecycle
- **Decided:** 2026-12-10, during P0-4.

### D15. Code layout and checks: one job per file, Biome for format and lint
- **Folders:** 3 to 10 files per folder, one level deep. Since 2026-12-11, `swap/` has seven: `cli`, `service`, `pricing`, `protocol`, `fiber`, `units` and, from P0-7, `measure`. Each test sits next to its module.
- **Layers:** files are grouped by layer (ARCHITECTURE.md, "Swap service"):
  - entry points (`run-swap`, `recover`, `status`, `server`, `trade`, `measure`) call the service or the roles;
  - the service (`service`, `runner`, `journal`) runs the swaps (D18);
  - roles (`maker`, `trader`) do one swap step per function and print nothing; `trade-client` runs the trader's steps through the service's API;
  - data access (`fiber`, `channels`, `store`, `price`) wraps the node calls, the log file and the price feed;
  - `rpc` is the transport;
  - logic (`checks`, `timing`, `recovery`, `quote`, `lifecycle`, `summary`, `stats`, `barrier`, `asset`, `format`, `hex`) is pure and tested without a node.
- **Size rule:** a code file over 150 lines is reviewed for parts that can become reusable modules, split only along real responsibilities. Accepted exception: `run-swap.ts` (about 200 lines, mostly the printed 8-step walkthrough), kept whole on 2026-12-10. P0-7 measures through the service instead (`trade-client.ts`), so `run-swap.ts` stays the printed walkthrough.
- **Checks:**
  - `npm run typecheck` runs `tsc` with `strict`, `noUnusedLocals` and `noUnusedParameters`.
  - `npm run lint` runs Biome 2.6.10 (`biome check`: format, recommended lint rules, import order); `npm run lint:fix` applies its safe fixes.
  - `npm test` runs the tests.
- **Biome:** one dev-only dependency, pinned exactly as its docs recommend. It replaces ESLint plus Prettier, which would mean several packages and configs. It checks `swap/**/*.ts` and the root JSON files; the hand-written Markdown docs are left out.
- **Sources:** https://biomejs.dev/guides/getting-started/
- **Decided:** 2026-12-10, by Felix, during P0-4.

### D16. Swap service storage: an append-only log file (resolves O3)
- **Why the service needs its own record:**
  - Fiber's Invoice RPC has `new_invoice`, `parse_invoice`, `get_invoice`, `cancel_invoice` and `settle_invoice`, but no way to list invoices.
  - A swap that stops before the maker pays out leaves only the maker's invoice, which can only be found by its hash `H`. Without our record, nobody cancels it, and the trader's CKB stays held until the node releases it, about 14 h later.
  - The maker's own money doesn't depend on this record: once the maker has paid out, `list_payments` finds the swap on its node (documented; not yet called by our code).
  - The record also keeps the agreed quote, and the swap status for the trader app and for P0-7.
- **Why a log file rather than SQLite:** fewer moving parts: plain files, about 40 lines of our own code, no Node upgrade. Node's built-in `node:sqlite` is a release candidate only from Node 24.15; we run 24.10, where it's still experimental. The trade-off: we own the crash-safety rules below, and lookups read the rebuilt in-memory state instead of running queries.
- **Rules:**
  1. One JSON object per line, ending in a newline. Only the swap service writes, using synchronous calls, so lines from different swaps never interleave.
  2. Save before acting. An action's line is on disk before the node is asked to do it; "swap started", with `H`, is written before the maker's invoice is created. A crash can then leave a logged swap with no invoice, but never an invoice we can't find.
  3. Every line is written with `appendFileSync(path, line, { flush: true })`, which flushes the file to disk before closing it. Measured on this Mac with Node 24.10: about 3.6 ms per line, against 0.03 ms without `flush`.
  4. On start, the service reads the file from the top, rebuilds every swap, and runs each unfinished one through `recoveryAction` (D14). A cut-off last line (no newline, or not valid JSON) is dropped: by rule 2, its action never happened. A bad line anywhere else means the file is damaged, so the service stops with an alert instead of guessing.
  5. Lines are never edited or deleted. The log never contains the secret `P` or any key.
- **Limits:**
  - A written line survives the service crashing. On Linux, the flush also covers a power cut. On macOS the drive can still lose cached data in a power cut (`man 2 fsync`); a full flush needs `F_FULLFSYNC`, which Node doesn't expose. SQLite has the same default on macOS (`PRAGMA fullfsync` is off).
  - The file only grows. Copying unfinished swaps into a fresh file is known debt, not needed at hackathon scale.
- **Sources:**
  - https://www.fiber.world/docs/api-reference/payments/invoice
  - https://www.fiber.world/docs/api-reference/payments/payment (`list_payments`)
  - https://nodejs.org/docs/latest-v24.x/api/fs.html (`appendFileSync`, `flush`)
  - https://nodejs.org/docs/latest-v24.x/api/sqlite.html (stability)
  - https://www.sqlite.org/pragma.html (`synchronous`, `fullfsync`)
- **Decided:** 2026-12-11, by Felix, during P0-5.

### D17. Price source: Binance's public market data (resolves O4)
- **What:** `GET https://data-api.binance.vision/api/v3/ticker/price?symbols=["BTCUSDT","CKBUSDT"]`, with no API key. Binance's docs name `data-api.binance.vision` as the host for market data only.
- **How a price is made:**
  - cWBTC is priced as BTC, because it's Testnet's stand-in for BTC.
  - CKB per BTC = BTCUSDT ÷ CKBUSDT. Binance's direct CKBBTC pair returned a price of 0 when checked, so it isn't used.
- **Why Binance:**
  - No key, live prices (the docs give the data source as "Memory"), and both prices in one request that costs 4 of the 6,000 weight units each IP gets per minute.
  - CoinGecko averages many exchanges, but without a key its limit is per IP and shared with everyone on that IP; its free Demo key needs an account.
  - OKX doesn't list CKB-USDT. A fixed rate makes quotes meaningless: the P0-3 placeholder is 100 CKB per BTC, while the market was about 31 million (BTC $47,445 ÷ CKB $0.001532; corrected during P0-6 from "31,000").
- **Rules:**
  - Fetch on a timer, not per quote: single calls took 2.5 to 3.7 s from this machine.
  - Quote only from a recent price. If the price is too old or the last fetch failed, refuse to quote; never fall back to a fixed rate.
  - Back off after HTTP 429, as Binance's docs require.
  - The refresh interval, maximum price age, spread and quote expiry are P0-6 settings.
- **Trade-offs:**
  - One exchange's price, not an average.
  - A quote fixes the rate, but the trader can wait about 4 h after the maker pays before settling (D4). On Testnet nothing of value is at risk; on Mainnet the spread would have to cover that move.
  - The request carries nothing about users or swaps.
- **Sources:**
  - https://github.com/binance/binance-spot-api-docs/blob/master/rest-api.md ("Symbol price ticker", "LIMITS", market data only)
  - Binance's live `exchangeInfo` (`REQUEST_WEIGHT` 6,000 per minute)
  - https://docs.coingecko.com/docs/errors-and-rate-limits
- **Decided:** 2026-12-11, by Felix, during P0-5.

### D18. Swap service: JSON over HTTP on localhost, one loop per swap that follows the node's state
- **API:** Node's built-in `http` module, no framework and no new dependency. It listens on `127.0.0.1:8300` only, like the node's RPC (D8).
  - `POST /quotes {traderPubkey, maxCkb}` returns a quote: `quoteId`, `ckbAmount`, `cwbtcAmount`, `ckbPerBtc`, `expiresAtMs` and the maker's pubkey.
  - `POST /swaps {quoteId, traderInvoice}` returns `paymentHash`, `makerInvoice` and `payByMs`.
  - `GET /swaps/<paymentHash>` returns the stage: `awaiting_payment`, `awaiting_settlement`, `completed`, `cancelled` or `alert`, with the reason.
  - Amounts are whole base units written as decimal strings, so no amount passes through a JavaScript number.
  - `maxCkb` is the most the trader will spend. cWBTC is sold in whole units and the CKB charged is rounded up to the shannon, so `ckbAmount` is at most `maxCkb`.
  - Errors come back as `{error}` with 400 (bad input), 404 (unknown), 409 (quote used, hash in use, no channels or balance), 410 (quote expired) or 503 (no fresh price). Anything else is a 500, with details only in the service's output.
- **Settings:**

  | Setting | Value |
  |---|---|
  | Spread | 1% (100 bps) |
  | Quote expiry | 30 s |
  | Window for the trader to pay | 60 s from the start of the swap |
  | Price refresh / maximum price age | 10 s / 30 s |
  | Swap size | 1 to 10,000 CKB (raised from 100 CKB by Felix on 2026-12-14, P1-7; the channels still limit each swap) |
  | Polling interval / retry after an error | 250 ms / 5 s |
  | Request timeout / body limit | 30 s / 16 KiB |

- **How a swap runs:**
  - Steps 3 and 4 (check the trader's invoice, create the maker's) run one swap at a time, so two requests can't use the same quote or hash.
  - Before creating the maker's invoice, the service checks both its log and the node (`get_invoice` by `H`). The docs say "Invoice creation is not automatically idempotent" (fiber-checkout, a community SDK page).
  - From then on, one loop per hash reads the maker's node every 250 ms (its invoice, its payment, any outgoing TLC) and `nextStep` (`lifecycle.ts`) picks the action. Nothing is decided from memory, so the same loop carries on after an error or a restart.
- **Rules on top of D14:**
  - An invoice still `Open` after the payment window is cancelled, so it can't be paid later.
  - `paying_out` is logged after the time checks pass and right before `send_payment`.
  - After paying, the service waits until its cWBTC TLC shows in the channel, to check the real lock, or until the payment has finished. A payment that's already `Success` means the trader settled and the maker holds `P`, so there's no lock left to check (fixed in P0-7: the wait used to miss such payments and time out after 60 s).
  - A payout refused by pathfinding ("no path found") still leaves a `Failed` payment on the node, so it isn't treated as "nothing sent": the loop retries 5 s later, sees `Failed` and cancels. Safe, 5 s slower (seen in P0-7).
  - If `paying_out` is logged but the node has no payment for `H`, the swap ends in `alert`: never pay twice.
  - If the node answers `send_payment` with an RPC error and holds no payment or TLC for `H`, nothing was sent, so the swap is cancelled and the trader's CKB goes back.
  - If the real outgoing lock fails its check after paying, the service logs an alert but carries on: the payment can't be taken back, and settling is still the maker's best move.
- **Found in P0-7 (v0.10.1 source, not the docs):** when the trader settles, the maker's node stores `P` (`channel.rs`), and every 60 s its `CheckChannels` timer settles any held invoice whose `P` it knows (`retry_hold_tlc_sets`, `network.rs`). So the CKB invoice gets settled within 60 s even without the service. `nextStep` already treats that as completed ("the maker already settled its invoice").
- **Probe, 2026-12-11:** a second `send_payment` for a hash whose payment had succeeded was refused with `Payment session already exists … status: Success`, and nothing moved. So the node also refuses that duplicate. Not tested: a hash whose earlier payment `Failed`.
- **Trade-offs (known debt):**
  - Polling costs 3 RPC calls per active swap every 250 ms. P0-7 measured swap times, not the RPC load itself: with 125 started at once, quote and start took 1.6 s at the median, against 28 ms one at a time.
  - Liquidity isn't reserved per quote. Two quotes can count on the same cWBTC; the later payout then fails, and that swap is cancelled with the trader's CKB returned.
  - No auth or rate limit, which is acceptable only while the API is on localhost. Each quote adds a log line, so spam would grow the log (D16).
  - One service process per maker node and log file. Two would break "one loop per hash".
- **Sources:**
  - https://nodejs.org/docs/latest-v24.x/api/http.html (`createServer` options, `requestTimeout`)
  - https://www.fiber.world/docs/build/community-sdk/fiber-checkout (invoice creation not idempotent)
  - https://www.fiber.world/docs/api-reference/payments/payment and https://www.fiber.world/docs/api-reference/payments/invoice
- **Decided:** 2026-12-11, during P0-6. The settings were approved by Felix in the P0-6 plan.

### D19. How we measure swaps (P0-7)
- **What runs:** `npm run measure` makes swaps through the swap service exactly as a trader would (`trade-client.ts`), with the local trader node. A sequential round runs swaps one after another; a burst starts them all at once. A held round starts them all at once too, but each swap waits after receiving its cWBTC until every other swap has too, or has failed, or 30 s have passed (`swap/measure/barrier.ts`). That keeps them all in flight together, which a burst doesn't (below); its swap times include the wait. Every swap spends 1 CKB, the service's minimum, to save liquidity.
- **Definitions:**
  - Swap time: from the quote request until the trader's CKB payment shows `Success`, which means the maker has settled. Stage times split it at each step of the swap flow.
  - Swaps per second: completed swaps ÷ the round's duration, from the first start to the last finish, failures included.
  - Median and p95: nearest-rank (`swap/measure/stats.ts`). The median of an even count is the lower of the two middle values.
- **Checks after each round:** no TLC of the round still holds funds; the service reports every swap finished; the trader's channel balances moved by exactly the total of the completed quotes.
- **What the numbers don't show:**
  - Both nodes run on one Mac: one trader, one maker, one pair of direct channels, no network delay. That gives the ceiling for one channel pair, not for the exchange.
  - Every wait polls every 250 ms: the trader's waits (`fiber.ts`) and the service's loop (`runner.ts`). A swap waits about four times in a row, so polling is most of a swap's time, and stage times come in steps of about 250 ms.
  - The docs' limit is 125 TLCs in flight per channel: `max_tlc_number_in_flight` is "the maximum number of in-flight TLCs our side will accept from the peer", 125 by default and fixed when the channel opens. Each swap holds one TLC in each channel.
  - The limit we actually hit is lower: about 90 payments pending per channel. Each pending payment multiplies the channel's chance of success in pathfinding by 0.95, and below 1% the channel is skipped (v0.10.1 source, `graph.rs`). Measured: 91 and 92 held together, then "no path found".
  - A burst doesn't put all its swaps in flight at once: the service starts them one at a time, and early swaps finish while later ones start. In the first run, a burst of 130 held at most about 73 at once; held rounds were added for that.
  - A round's duration ends with its slowest swap, so one stuck swap sets the round's swaps per second.
- **Sources:**
  - https://www.fiber.world/docs/api-reference/channels/channel (`open_channel`, `accept_channel`)
  - Nearest-rank method: Wikipedia, "Percentile" (not a Fiber doc)
  - Fiber v0.10.1 source, `crates/fiber-lib/src/fiber/network.rs` (`CHECK_CHANNELS_INTERVAL`, `retry_hold_tlc_sets`), `channel.rs` (`store_preimage` on a fulfilled TLC; the TLC count check), `graph.rs` (`eval_and_update`, `DEFAULT_MIN_PROBABILITY`, `ChannelStatElem`) and `crates/fiber-types/src/channel.rs` (`is_fail_remove_confirmed`)
- **Decided:** 2026-12-11, in the P0-7 plan approved by Felix.

### D20. Web app: Vite + React + TypeScript (resolves O2)
- **What:** Vite builds the trader app, React draws the screens, and the code is TypeScript (D11). The wallet connects through CCC's React connector (`@ckb-ccc/connector-react`), and the browser Fiber node is fiber-js 0.10.1. The build output is static files.
- **Why:**
  - The fiber-js docs ask for an ESM build pipeline ("Vite, Next.js, Webpack 5, or an equivalent tool"), WASM served as `application/wasm`, and cross-origin isolation through separate entry pages: a Document-Isolation-Policy entry (`isolate-and-credentialless`) with a COOP/COEP fallback. For that, the docs point to the `fiber-wallet` example, which uses Vite and React, so we follow a layout that already works.
  - Nervos's docs say to prefer CCC for dApps and to use `@ckb-ccc/connector-react` for React wallet connection.
  - We don't need Next.js's server features: our API is the swap service (D18). Static files can go on free hosting (D22).
- **Risks:**
  - `fiber-wallet` is a community repository, not an official SDK. It loads fiber-js from a git build and patches it at start-up. P1-3 checks whether the npm 0.10.1 package works without that patch. Checked in W2: it does. The npm build doesn't contain the patched line and only logs a harmless deprecation warning.
  - Safari and iOS can't reliably meet the isolation and CORS rules. The docs say to use the redirect signing flow from External Funding there.
  - New packages (Vite, React, CCC, fiber-js) are added in P1-3, pinned exactly, each approved by Felix first.
- **Sources:**
  - https://www.fiber.world/docs/build/sdk/wasm-node (build pipeline, `application/wasm`, isolation headers and entry pages, `fiber-wallet`, Safari)
  - https://www.fiber.world/docs/concept/channels/external-funding (redirect signing flow; the `fiber-wallet` example with CCC)
  - https://docs.nervos.org/docs/ai-agents/ai-resource and https://docs.nervos.org/docs/integrate-wallets/ccc-wallet (CCC, `@ckb-ccc/connector-react`)
  - https://github.com/joii2020/fiber-wallet at commit `77decbbe` (community example)
- **Decided:** 2026-12-11, by Felix, in P1-1.

### D21. Browser traders reach the maker through our own `/wss/` endpoint, behind a Cloudflare tunnel (resolves O5)
- **What:**
  - The maker announces `/dns4/fiber.<domain>/tcp/443/wss` on Felix's own domain, which is on Cloudflare. A named Cloudflare Tunnel carries that address to the WebSocket listener `fnn` already has on its P2P port 8228. `cloudflared` runs next to the maker and only dials out, so the machine opens no inbound ports, and Cloudflare provides the TLS certificate.
  - The swap service's API is published the same way at `api.<domain>`, pointing at `127.0.0.1:8300`. The node's RPC on port 8227 is never published (D8).
  - In local development, the browser node connects to `/ws/` on localhost, which the docs allow for local development only.
- **Why our own endpoint, not multi-hop through a public node:**
  - To buy cWBTC through a public Testnet node (bottle or bracer), the trader would need a channel from that node carrying cWBTC towards them, which we can't arrange.
  - Each hop changes the lock-time rules we set in D13, and a route isn't guaranteed.
  - A direct channel pays no routing fees.
- **Why a tunnel, not the docs' nginx setup:** Fiber's WSS guide puts nginx with a certificate in front of the node and opens ports 80 and 443. A tunnel needs neither, costs nothing, and its certificate is trusted by browsers, which the docs require for `/wss/`.
- **Risks:**
  - The Fiber docs don't cover Cloudflare. P1-3 must show one browser node connecting, opening a channel and completing a swap through the tunnel before we rely on it.
  - Cloudflare closes idle WebSockets and drops connections when it restarts its servers, so the trader app must reconnect. A short drop loses no funds, since held payments last hours, but it can stall a swap.
  - **Fallback:** the docs' nginx WSS setup, on the same server and domain.
- **Deployed (P1-7, 2026-12-14):** the tunnel is named `oppalix`, and `cloudflared` 2026.12.0 runs as a system service on the VM.
  - The names are `oppalix-fiber.felabs.dev` → `http://127.0.0.1:8228` and `oppalix-api.felabs.dev` → `http://127.0.0.1:8300`, not `fiber.<domain>` and `api.<domain>`. Felix, 2026-12-14: felabs.dev is a company domain, so each name carries the app's name.
  - They stay one level deep (dashes, not `api.oppalix.felabs.dev`): Cloudflare's free Universal SSL certificate covers only the root domain and first-level subdomains.
  - **The risk above is retired:** a WebSocket request to `wss://oppalix-fiber.felabs.dev` got HTTP 101 and then the node's own handshake, and Felix's full run on https://oppalix.felabs.dev opened channels and swapped through the tunnel.
- **Sources:**
  - https://www.fiber.world/docs/build/sdk/wasm-node (`/wss/` on HTTPS pages, trusted certificate, `/ws/` for local development)
  - https://github.com/nervosnetwork/fiber/blob/v0.10.1/docs/fiber-node-wss.md, linked as "WSS Configuration" from https://www.fiber.world/docs/quick-start/run-a-node
  - Cloudflare: https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/, https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/get-started/create-remote-tunnel/, https://developers.cloudflare.com/network/websockets/, https://developers.cloudflare.com/fundamentals/reference/connection-limits/, https://developers.cloudflare.com/ssl/edge-certificates/universal-ssl/limitations/
- **Decided:** 2026-12-11, by Felix, in P1-1.

### D22. Hosting: the maker on a Google Cloud free-trial VM in Europe, at $1 or less
- **What:**
  - One VM in a European region runs the maker `fnn`, the swap service and `cloudflared` (D21).
  - The VM's maker is a fresh node with its own key, funded from the faucets.
  - Felix's Mac keeps the current two nodes for development.
  - The web app (D20) goes on free static hosting.
- **Why:**
  - **Budget:** Felix's limit for the hackathon is $1 of billing. The free trial gives $300 of credit for 90 days, and Google bills nothing unless the account is upgraded by hand.
    - A paid VPS costs more: Hetzner's smallest server is about €5.50 a month since June 2026, so $1 lasts 4 to 5 days.
    - Render's free plan sleeps after 15 minutes and wipes its files on restart, and its always-on plans start at $7 a month.
  - **Always on:** a node only settles held payments while it runs (P0-4), and the Mac isn't always on.
  - **Europe, not Google's always-free VM:** that VM is US-only, and forum reports say Binance answers some US and cloud addresses with HTTP 451. That would break our price source (D17).
  - **A fresh maker, not a copy of the Mac's:** two running copies of one node could publish an old channel state and lose funds.
- **Checks on the VM, before we rely on it:**
  1. One request to our Binance price URL. If it's refused, delete the VM and pick another region. **Passed 2026-12-13:** HTTP 200 with both prices from `europe-west1`.
  2. Swap time from that distance. **Measured 2026-12-14:** about 2.1 s per swap through the tunnel, against 0.8 to 1.1 s on the Mac (P0-7). Five browser swaps, from the service's log (`swap_started` to `finished`): 2.10, 2.12, 2.11, 2.11 and 2.63 s. In each, about 0.8 s passed before the trader's payment arrived (1.3 s in the slowest) and 1.32 s from paying out to settling.
  3. Data transfer used. **Measured 2026-12-14** from the VM's network counter (`/proc/net/dev`): about 30 MB an hour, two-thirds of it outgoing. That is about 0.7 GB a day, or 21 GB in 30 days. Trading doesn't change it: a 2-minute window with nothing in the log ran at 29.8 MB an hour, and a 35-minute window with 9 minutes of a trader's open page, about 17 quotes and one swap at 29.6 MB an hour. So a swap's own traffic is too small to see against the background, which we haven't broken down. The trial credit pays for it.
- **Deployed (P1-7, 2026-12-13 to 2026-12-14):**
  - The VM is `oppalix-maker`: Debian 12, x86_64, `europe-west1`.
  - Docker, not the native binary (D5). The maker and the swap service each run in a container with host networking. The swap service is the Node image `node:24.10.0-slim` running our code from a git clone, with no npm packages to install.
  - The server maker was funded from the Mac maker, not the CKB faucet: 20,000 CKB in one transaction, already split into 10 cells of 1,000 CKB and one of 10,000 (D26). One signature did both, where the faucet would need a split afterwards. Its 100 cWBTC came from the cWBTC faucet.
  - The web app is on Cloudflare Pages (D33).
- **Ends:** the trial was enabled on 2026-12-11 and ends after 90 days. Google then shuts the VM down unless Felix upgrades.
- **Sources:**
  - Google Cloud: https://docs.cloud.google.com/free/docs/free-cloud-features, https://cloud.google.com/signup-faqs
  - Hetzner: https://www.hetzner.com/cloud/cost-optimized
  - Render: https://render.com/docs/faq, https://render.com/hosting/docker
  - Binance 451 reports (forum, not official): https://dev.binance.vision/t/api-error-451-unavailable-for-legal-reasons/13828
- **Decided:** 2026-12-11, by Felix, in P1-1.

### D23. Trader web app scope for the hackathon (P1-3)
- **What:**
  - **Chromium browsers only** (Chrome, Edge). The app loads through a Document-Isolation-Policy entry page; other browsers see a notice asking them to use Chrome or Edge.
  - **Buying cWBTC with CKB only.** Selling cWBTC back comes later. *(Changed 2026-12-12: selling is built, D28.)*
  - **`web/` is a separate npm project** with its own `package.json`. The swap service keeps zero runtime dependencies, and the web app imports only pure modules from `swap/` (checks, timing, units).
- **Why:**
  - Firefox and Safari need COOP/COEP isolation, which breaks wallet popups. The docs send those browsers to a redirect signing flow (the `fiber-wallet` example's is about 650 lines), which we can't build and test before 2026-12-17.
  - One direction is enough to show the swap, and it halves what users must test.
- **Sources:** https://www.fiber.world/docs/build/sdk/wasm-node (isolation entry pages, Safari), https://www.fiber.world/docs/concept/channels/external-funding (redirect signing)
- **Decided:** 2026-12-11, by Felix, approving the P1-3 plan.

### D24. A browser trader's channels: the wallet funds the CKB channel, and the browser node's own key pays the cWBTC reserve
- **What:**
  - **CKB channel:** the browser opens it to the maker with external funding, so the wallet (JoyID) signs and keeps its key (D7). At least 200 CKB: 100 spendable and the 100 CKB reserve.
  - **cWBTC channel:** once the CKB channel is ready, the maker opens a private cWBTC channel to the trader, capped at 0.001 cWBTC per trader (W6), one per trader. The browser accepts it with 0 cWBTC and the wallet's lock as its shutdown script.
  - **Its 185 CKB reserve:** accepting a cWBTC channel takes 185 CKB from the accepting node's own key. So the wallet first sends 260 CKB to the browser node's CKB address in one ordinary transfer (W5): the 185 CKB reserve, a little more because the JoyID shutdown script's args are 2 bytes longer than a standard lock's, and a change cell of at least 61 CKB.
  - **The browser node's CKB key** is made once with `randomSecretKey()`, stored next to the node key, and passed on every start.
- **Why:**
  - A browser node has no CKB of its own, and in v0.10.1 an external-funding flow exists only for opening a channel, not for accepting one.
  - **Why not a one-way channel (tested in P1-3 S1):** the docs say the acceptor of a one-way channel "does not contribute any funds". On Testnet, a v0.10.1 trader node accepting a one-way 1 cWBTC channel with 0 funding still put in 185 CKB. In the source, `accept_channel` (`network.rs`) always adds the acceptor's reserve, at v0.10.1 and v0.11.0-rc2. One-way would also stop traders selling cWBTC back later.
  - **Why not have the browser open the cWBTC channel with external funding (option B):** untested parts (a 0 cWBTC open, external funding for a token channel, the maker accepting by hand), with a real chance one fails on v0.10.1.
- **Why the stored key:** without `ckbSecretKey`, fiber-js makes a new random CKB key on every start and doesn't keep it (`wasm-lib.rs`, v0.10.1 source). Funds at the old key's address would be lost.
- **Risks:**
  - **This departs from D7 and the docs' advice** to keep funds in the wallet. The docs say an app that manages the CKB key "must also handle local encryption, backup, recovery, and fund security".
  - **How the keys are kept (W2):** in the site's local storage, unencrypted, with no backup. Kept that way on purpose (D32).
  - **What stays in the browser key:** the change from the reserve transfer. If the user clears browser data, that change is lost. The channel balances and reserves aren't: S1 showed a cooperative close sends the accepting side's funds to the shutdown script it named, which here is the wallet.
  - **Trader minimum:** about 385 CKB plus the trade amount in the wallet. Both reserves come back when the channels close.
- **Sources:**
  - https://www.fiber.world/docs/concept/channels/unidirectional-channel (the acceptor claim)
  - https://www.fiber.world/docs/build/sdk/wasm-node ("Key Management": `ckbSecretKey`, `randomSecretKey()`, the advice on external wallets)
  - https://www.fiber.world/docs/concept/channels/external-funding
  - https://www.fiber.world/docs/api-reference/channels/channel (`open_channel` `one_way`, `accept_channel` `shutdown_script`)
  - Source: `network.rs` `accept_channel` at tags v0.10.1 and v0.11.0-rc2; fiber-js `wasm-lib.rs` at v0.10.1
  - Testnet: funding transaction `0x7c5c2145929c00b3440bf14a2436698ebd9465f6e41c0ce365538b8d21af310c`, closing transaction `0xbb4e97a21d2defca72f5f625ce6923aecfa016ab74c6101d470a26adacd1cf73`
- **Decided:** 2026-12-11, by Felix (option A), after P1-3 S1.

### D25. Funding the trader's CKB channel from JoyID: what external funding needs in practice (P1-3 W4)
- **What:**
  - **JoyID's contract cells** are looked up by type-id at the time of opening (`client.getCellDeps`) and checked to be live before anything is signed, then passed to Fiber as `funding_lock_script_cell_deps`.
  - **Fee:** the app asks Fiber for `funding_fee_rate` 3,000 shannons/KB. After JoyID signs, the app checks the real fee against CKB's minimum for the transaction's size, counting 85 bytes for every witness the maker hasn't signed yet.
  - **Before submitting:** if signing, the "only witnesses changed" check or the fee check fails, the app calls `abandonChannel`, which the docs allow until submission.
  - **Status:** while a channel isn't ready, the page asks CKB's `get_transaction` directly, on the same node the browser's Fiber node uses, and shows a rejection.
  - **Cancel:** if CKB rejected a submitted funding transaction, a "Cancel this opening" button moves the wallet's plain CKB cells back to its own address in one JoyID-signed transaction. Fiber then marks the opening FUNDING_ABORTED.
- **Why:**
  - CCC 2.3.1 ships JoyID contract cell locations that JoyID has since replaced; the first Testnet funding transaction was rejected for it (`0x48663f92…`).
  - Fiber sizes the funding fee for a 65-byte secp256k1 signature at 1,000 shannons/KB, which is CKB's minimum; JoyID's signature is 347 bytes. On the successful funding transaction `0x8593f487…`, Fiber priced 897 bytes while the real size was 1,179, so the default rate would have paid 897 shannons, below the 1,179 minimum.
  - After `submitSignedFundingTx`, an opening can't be abandoned; the only recovery is spending a funding input, which costs the trader a transaction. So everything that can fail must fail before submission.
  - CCC's `getTransaction` returns nothing for a rejected transaction, because CKB sends no body for one.
- **Sources:** fiber.world External Funding, WASM node, Channel RPC and config reference; ckb `rpc/README.md` (`get_transaction`, `tx_pool_info`); source, not docs: Fiber v0.10.1 `funding_tx.rs`, `channel.rs`, `in_flight_ckb_tx_actor.rs`, `tx_tracing_actor.rs`; CKB `tx-pool/src/util.rs` (`check_tx_fee` uses size, not weight; read on `develop`, not pinned); CCC 2.3.1 `transformers.ts`, `client.ts`, `transaction.ts`; JoyID signer 1.2.8.
- **Testnet evidence (2026-12-11):** rejected funding `0x48663f92…48b4`; cancel `0x43d2a2cc…fc8b` (831 bytes, JoyID witness 347 bytes); funding `0x8593f487…61cc7`, committed, channel ready at 20:40:02 UTC.
- **Risks:** the 3,000 rate is fixed rather than computed; a wallet with a still larger signature would be refused by the check, not stuck. The CKB rule was read from `develop`.

### D26. The maker keeps its CKB in several plain cells (P1-3 W4 follow-up)
- **What:** ten plain cells of 1,000 CKB each, plus one holding the rest (89,553.99987109 CKB on 2026-12-11). Made in one transaction, `0x775c8952…9c9802`, built unsigned with `ckb-cli tx init`, `add-input` and `add-output`, then signed and sent by Felix with `ckb-cli tx sign-inputs` and `tx send`.
- **Why:**
  - Fiber holds the cells an opening uses until that opening ends, and its picker skips held cells (`held_cells.rs`, v0.10.1 source, not docs). With one plain cell, one stuck opening left the maker unable to fund any other, which happened on Testnet on 2026-12-11 (W4, second attempt).
  - 1,000 CKB covers one funding several times over: the maker adds 100 CKB to each CKB channel it accepts (`auto_accept_channel_ckb_funding_amount`, default 100 CKB, which our config keeps), the cWBTC channels it opens need its reserve, and every funding needs a fee and a change cell of at least 61 CKB.
  - Ten cells allow ten openings in flight at once before the large cell is needed, enough for the hackathon.
  - One transaction with eleven outputs needs one signature; the docs' `ckb-cli wallet transfer` makes one cell per transaction, so ten cells would take ten signatures, each after the previous one confirms.
- **Sources:** fiber.world config reference (`autoacceptchannelckbfundingamount`); docs.nervos.org capacity page (61 CKB minimum) and run-devnet-node (`wallet transfer`); ckb-cli 2.0.0 `tx --help` (the `tx` subcommands aren't in either doc set); Fiber v0.10.1 `held_cells.rs` (source).
- **Risks:** fundings return change as new cells, so the cells shrink and change over time; if the maker moves to a new key (P1-7), the split must be repeated. Whether Fiber tries the small cells before the large one wasn't checked; it doesn't affect whether one stuck opening can block the rest.

### D27. The trader page follows Felix's Trading App design (P1-3)
- **What:**
  - **Layout:** Felix's "Trading App" boards (Trade and Mobile, light and dark, received 2026-12-12). The market goes on the left: pair, price, 24h change, stats, range buttons, chart, then "Your channels". The Buy card goes on the right, with "Your balances" under it (moved to a profile page on 2026-12-14, D34). Below 1024 px the columns stack, and a fixed Buy button jumps to the card.
  - **Look:** Inter for text and Space Grotesk for prices and headings (Latin subsets from Google Fonts, SIL OFL, 48,260 and 22,320 bytes, in `web/public/fonts`). Black and white, with green for a rise and red for a fall. Light and dark come from CSS `light-dark()`: the page follows the system setting until the theme button sets `data-theme` on `<html>`, kept in local storage.
  - **Every number is real:**
    - **Chart and 24h stats:** Binance's 15-minute closes.
    - **BTC and CKB prices:** the maker's live Binance price.
    - **Buy card:** a live quote, asked half a second after typing stops and again 3 s before it expires.
    - **Balances:** your channels and your JoyID wallet.
  - **Parts of the design left out**, because Oppalix has nothing real to show for them:
    - the Dashboard, Market and Portfolio tabs, and the phone's bottom bar (one page);
    - the bell (no notifications);
    - 24h volume and market cap (Binance's market, not ours);
    - the portfolio's weekly change (no balance history);
    - the Sell tab and the ⇅ button (selling isn't built, D23). *(The Sell tab came back with D28; the ⇅ button stays out.)*
  - **Compare exchanges** becomes "Your channels": each side, a split bar, and the status.
- **Price history:** two new service routes.
  - `GET /prices` gives the live price.
  - `GET /prices/history?range=1h|24h|1w|1m|1y` divides BTCUSDT closes by CKBUSDT closes from Binance's `GET /api/v3/klines`, bar by bar. That's the same public market data as D17, now with history. Each range is kept for 60 s, so open pages make few Binance requests.
  - The page labels these "Binance's prices, before the maker's 1% spread".
- **Why:**
  - Felix's design.
  - Through the service rather than from the browser, so the page has one source for prices. The service also already handles Binance's errors.
- **Sources:**
  - Binance `rest-api.md` ("Kline/Candlestick data": parameters, intervals, 1000-bar limit).
  - Google Fonts css2 API (the font files).
  - `light-dark()` and `color-scheme` were used without reading their docs in this session. The modern-web-guidance lookup was blocked. The page was checked in the built-in Chromium browser in both themes.
- **Decided:** 2026-12-12, by Felix ("Yes, build it").

### D28. Traders can sell cWBTC back for CKB (P1-3)
- **What:**
  - **The swap:** a sell is the same 8 steps as a buy with the two coins swapped.
    - The trader's invoice (step 2) is for CKB.
    - The maker's hold invoice (step 4) is for cWBTC: it carries cWBTC's type script, and its amount is in cWBTC units.
    - The trader pays the cWBTC over its cWBTC channel (step 5), and the maker pays the CKB over the CKB channel (step 6).
    - The lock times (D13), the invoice checks and the recovery rules don't change. `swap/units/legs.ts` says which coin each leg moves, and both the maker and the browser use it.
  - **Price:** the trader sells an exact number of cWBTC units. It gets their CKB value at Binance's price less the 1% spread, rounded down to the shannon, so the rounding costs it less than one shannon. The same swap-size limits as a buy apply (D18: 1 to 10,000 CKB since 2026-12-14).
  - **Limit:** the maker pays out from its own side of the trader's CKB channel, which holds the CKB that trader has paid it by buying. If that can't cover a sale, the quote is refused with the amount the maker holds. On 2026-12-12 the maker held 68.68322191 CKB on its side of Felix's channel, and Felix held 192 cWBTC units.
  - **The API:** `POST /quotes` takes `{ traderPubkey, side: "sell", cwbtcAmount }`. A request without `side` is still a buy, so older clients work.
  - **The log:** quote lines now record their side. Lines written before this replay as buys, since every swap then was one.
  - **The browser:** the trade card has the design's Buy and Sell tabs (D27 had left Sell out).
- **Why:** Felix, 2026-12-12: with buying only, a trader who bought cWBTC had no way back to CKB except closing the channel, which the app can't do and which pays out cWBTC, not CKB. Testers would hit this first.
- **Found while building:** `encodeScript` used Node's `Buffer`, which the browser doesn't have. The browser only called it on a sell, to check the maker's cWBTC invoice. It now builds the hex with strings and still matches the bytes `parse_invoice` returned on Testnet.
- **Sources:**
  - fiber.world Invoice, "User Defined Tokens": an invoice is for a token when it carries `udt_type_script`, and its amount is in the token's base units.
  - fiber.world Hold Invoice: paying a hold invoice is the same as paying a regular one.
  - The `new_invoice` and `send_payment` RPC reference.
- **Testnet evidence (2026-12-12), from our command-line trader node (`npm run trade -- --sell 30`):**
  - The sell completed in 1.1 s: 30 cWBTC units for 10.62630912 CKB at 35,778,818.6 CKB per BTC, hash `0x5f5cd0f2…6215fe`.
  - On the maker's node, its invoice is a token invoice for 30 units, now `Paid`, and its CKB payout `Success` with no fee.
  - The trader's channels moved by exactly +10.62630912 CKB and −30 units.
  - A 10 CKB buy run afterwards also completed, with exact balances.
  - Refused with HTTP 400: 1 unit (under 1 CKB), 400 units (over the 100 CKB limit of the time), a missing amount, and an unknown side.
  - Felix's sell from Chrome, 00:03:57 UTC: 200 cWBTC units for 70.85718781 CKB, `completed` 0.81 s after it started (hash `0x44c2b688…f719f`). On the maker's node, its cWBTC invoice for 200 units is `Paid` and its CKB payout `Success`, with no fee. His channels moved by exactly the quoted amounts: cWBTC 192 + 27 (a buy at 00:01) − 200 = 19 units; the maker's CKB side 68.68322191 + 9.74693442 − 70.85718781 = 7.57296852 CKB; no pending TLCs.
- **Risks:**
  - The maker now also holds cWBTC that traders sell back, so it carries the price risk both ways, as any market maker does.
- **Decided:** 2026-12-12, by Felix ("make sure i can both buy and sell assets"; plan approved with "Yes, build it").

### D29. The wallet button and menu in the header (P1-3)
- **What:**
  - **No wallet:** the header has a "Connect wallet" button that opens CCC's connector (JoyID only, as before). Setup step 1 keeps its own button.
  - **Connected:** the button is the design's "● Connected ckt1…x8f2 ⌄". It opens a menu with:
    - the wallet's name and icon;
    - the full address and a Copy button;
    - the CKB in the wallet;
    - Disconnect, with a note that the channels stay with this browser's node.
  - **The maker's status** is now its own pill next to the wallet button.
  - **On a phone,** both pills keep their labels for screen readers only.
- **Why:** Felix, 2026-12-12: the page had no clear way to connect a wallet. The header said "No wallet" and nothing more, and once connected you couldn't see the full address, copy it or disconnect.
- **How:**
  - The menu is an HTML `popover`, so Escape or a click outside closes it.
  - It hangs under the button with CSS anchor positioning, which Chromium has (D23). Without it, the menu would show in the middle of the screen.
  - Both were checked in the built-in Chromium 156 browser, not against the modern-web guidance, whose lookup is still blocked.
- **Sources:**
  - docs.nervos.org's CCC "Using the Wallet Connector" example (`useCcc()`'s `open` and `wallet`).
  - `disconnect` isn't in the docs. It's in `@ckb-ccc/connector-react` 2.3.1's own types (`dist/hooks/useCcc.d.ts`).
- **Known gap:** if a trader connects a different JoyID account from the one that funded the channels, closing the channels still pays the first account, and the page doesn't warn about it.
- **Decided:** 2026-12-12, by Felix ("Yes, build it").

### D30. Withdrawing to the wallet: a cooperative close, then the node's own CKB (P1-3)
- **What:**
  - **Withdraw card**, under "Your balances" (on the profile page since D34): "Withdraw to my wallet", then a confirm step, then "Close channels and withdraw".
    - The confirm step lists what each channel sends back (your side plus its reserve: 100 CKB for the CKB channel, 185 CKB for the cWBTC one) and what you give up: new channels and the four setup steps to trade again.
    - The button is off while a swap is running (a held payment on either side) or a channel is still opening.
    - It closes each channel with `shutdown_channel`, `force: false` and no `close_script`, so each side goes to the shutdown script saved at opening, the JoyID lock.
    - While it closes, its progress takes the trade card's place. It follows each channel with `list_channels` (`include_closed: true`) until `Closed`, then asks CKB until the closing transaction is committed, with an explorer link.
    - A refused close says why. "Peer is offline" reads as "the maker is offline, try again in a minute".
    - A close running when the page loads is followed too.
  - **"Your node's CKB" card**, once no channel is open: sends everything the browser node's own key holds, plain CKB and any cWBTC, to the connected JoyID wallet in one transaction.
    - It's signed with the node's stored CKB key through CCC's `SignerCkbPrivateKey`, so there's no JoyID popup. It first checks that key's lock is the node's address.
    - The amounts shown are the built transaction's own, and the button sends exactly that.
  - **No force close button.** Only if Felix decides on it later.
- **Why:** Felix, 2026-12-12: the use case says the trader keeps custody, and until now there was no way back to the wallet. Test A showed a cooperative close pays the JoyID lock exactly. Test B showed that after a force close the trader's share lands on the node's own key, cWBTC included, so the sweep covers both coins (Felix: "Yes, build step 2").
- **Sources:**
  - `shutdown_channel` and `list_channels` (`include_closed`): fiber.world RPC reference. fiber-js 0.10.1 types: `shutdownChannel`, `ListChannelsParams`, `Channel.shutdown_transaction_hash`.
  - Reserves: fiber.world Network Resources (100 CKB per side of a V2 CKB channel), Transfer Stablecoins (185 CKB per side for Testnet cWBTC), and Unidirectional Channels (the reserve comes back on close, less the closing fee).
  - The token transfer follows docs.nervos.org "Create a Fungible Token": `SignerCkbPrivateKey`, the token balance with `getInputsUdtBalance`, xUDT's cell deps with `addCellDepsOfKnownScripts`, then the fee. The docs collect token cells with `completeInputsByUdt`; we use `completeInputsAll`, since the sweep sends every cell.
  - CCC 1.24.0 (core): `completeInputsAll` collects only plain cells by default; `completeFeeChangeToLock` sends what's left to the wallet. cWBTC cells are found with the signer's `findCells` and cWBTC's type script, which matches by prefix (CCC's own filter code), so each cell's type is also checked exactly (`holdings/wallet-cwbtc.ts`).
- **Checked:**
  - Unit tests for the close (`close-channels.test.ts`).
  - The sweep builder run read-only against Testnet on the native trader node's lock (3 cells: plain CKB and cWBTC): one cWBTC output to the JoyID lock, the rest as change to it, amounts balanced. Nothing signed or sent.
  - Felix's withdrawal from Chrome on Testnet, 2026-12-12: both channels closed cooperatively in about a minute, and both closing transactions paid Felix's JoyID lock the exact amounts, and the node transfer sent 74.99992614 CKB there (PROJECT_STATE).
- **Known gaps:**
  - Whether the browser node (fiber-js) settles a force close by itself isn't tested (PROJECT_STATE, test B).
  - The closing transactions pay the JoyID account that opened the channels, even if another one is connected now (D29's gap).
  - A reload after a channel is `Closed` loses that channel's progress line; the funds are unaffected.
  - ~~The page doesn't show the cWBTC a withdrawal returns, or the CKB held in that cWBTC cell.~~ Fixed 2026-12-12: "Your balances" shows both (PROJECT_STATE).
  - ~~The node transfer collects token cells with the indexer's type filter, which matches by prefix, without an exact check.~~ Fixed 2026-12-12: it uses the same exact cWBTC finder as "Your balances" (PROJECT_STATE).
- **Decided:** 2026-12-12, by Felix ("Yes, build step 2").

### D31. "Your balances" counts every CKB in the wallet (P1-3)
- **What:** a row "CKB held in your DOBs and other cells in JoyID", counted in the dollar total. With the plain CKB and the CKB held with cWBTC (D30), the CKB rows add up to the CKB in all the wallet's cells, the figure JoyID shows.
- **Why:** Felix, 2026-12-12: Oppalix showed 18,276.69 CKB in the wallet and JoyID 180,482.69. The other 162,206 CKB sits as the capacity of DOB (Spore) cells, another token's cells and three cell types we didn't identify.
- **How:**
  - `holdings/wallet-capacity.ts` asks for the capacity of all live cells under each of the wallet's addresses (CCC's `client.getCellsCapacity`, lock search, no filter). The row is that total, less the plain CKB and the CKB held with cWBTC, and never below zero, since the three are separate reads.
  - It's read every 10 s with the rest of the wallet.
- **Sources:**
  - CKB RPC reference, Indexer `get_cells_capacity`: "Returns the live cells capacity by the lock or type script". It doesn't say outright that a lock search with no filter includes cells with a type or data.
  - Checked on Testnet instead: for Felix's JoyID lock it returned 180,482.68965975 CKB, the sum of all 22 cells listed one by one, and JoyID's own figure.
- **Trade-off:** that CKB can't be traded. It only comes free by destroying the DOBs or moving those tokens, so the dollar total now includes value that isn't spendable.
- **Still different from JoyID:** the dollar figure. Oppalix uses Binance's price (D17), about $0.0013 per CKB on 2026-12-12; JoyID's figure works out to about $0.00047, from a source we haven't found. Felix, 2026-12-12: "Keep Binance's price", the price Oppalix quotes trades at.
- **Decided:** 2026-12-12, by Felix ("Yes, build it").

### D32. No passphrase and no key backup for the browser node (P1-3)
- **What:** the browser node's keys stay as D24 keeps them: made once and stored in the site's local storage, unencrypted, with no backup. The trader never sees or handles them.
- **Why:** Felix, 2026-12-12: Oppalix must be simple for everyone, and most of the time users shouldn't know they're working under Fiber. The hackathon committee's rules say to build the core flow first and not to turn AI suggestions into extra screens. A passphrase lock built and checked that day put a screen in front of every trader, so it was removed before it was committed.
- **Trade-off:** the risk recorded in D24 stays. Anything that can read the browser's site data can copy the keys, and clearing that data loses them. The docs say an app that manages the CKB key "must also handle local encryption, backup, recovery, and fund security" (https://www.fiber.world/docs/build/sdk/wasm-node, Key Management).
- **Decided:** 2026-12-12, by Felix ("Yes, undo it").

### D33. The public site: Cloudflare Pages, settings built in, and the API open to that site only (P1-7)
- **What:**
  - **Hosting:** the web app is the Cloudflare Pages project `oppalix`, connected to the GitHub repository. Each push to `main` rebuilds it with `cd web && npm ci && npm run build`, output `web/dist`, `NODE_VERSION` 24.10.0. It's served at https://oppalix.felabs.dev.
  - **Isolation headers:** `web/public/_headers` sends the same `Document-Isolation-Policy` and `Cross-Origin-Resource-Policy` headers the Vite dev server sends (D20, D23), because fiber-js needs a cross-origin isolated page.
  - **Settings built in:** `web/.env.production` holds the server maker's pubkey and address and the API's address. Vite reads that file only for production builds and writes the `VITE_` values into the site's code, so `npm run dev` keeps the Mac's maker and the `/api` proxy. They're public values: Vite warns that `VITE_` settings must not hold secrets, and these don't.
  - **CORS:** the swap service answers browsers from one origin only, set by `ALLOWED_ORIGIN=https://oppalix.felabs.dev`. It names that origin with `Vary: Origin`, answers the preflight a JSON POST needs with 204, and lets browsers cache it for 7,200 s, Chromium's cap. Unset, as on the Mac, no other site may call it.
- **Why:** Pages is free and builds from git with no server of ours. One allowed origin keeps other sites from using our API from a visitor's browser. Building the settings in needs no config request at start-up.
- **On the way:** Felix's first try created a Worker (`workers.dev`) that served the `web/` source folder, so the page was blank. A Pages project with the build settings above works, and the Worker was deleted.
- **Still missing:** auth and rate limits on the API (D18 debt).
- **Sources:**
  - Cloudflare Pages: https://developers.cloudflare.com/pages/get-started/git-integration/, https://developers.cloudflare.com/pages/configuration/build-configuration/, https://developers.cloudflare.com/pages/configuration/monorepos/, https://developers.cloudflare.com/pages/configuration/headers/, https://developers.cloudflare.com/pages/configuration/custom-domains/
  - Vite: https://vite.dev/guide/env-and-mode
  - MDN: https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS, https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Access-Control-Max-Age
  - fiber-js isolation: https://www.fiber.world/docs/build/sdk/wasm-node
- **Decided:** 2026-12-14, by Felix, approving each change ("Yes, make it", "Yes, commit and push").

### D34. The swap shows in a modal, and a profile page holds "Your balances" and withdrawing (P1-7 follow-up)
- **What:**
  - **The swap modal** (`web/src/swap-dialog/`): pressing Buy or Sell opens a modal over the page. It shows each step of the swap, then "You got … for …" or why the swap stopped and what happened to the trader's funds. It can't be closed while the swap runs. Once it ends, Done or Esc closes it and the trade card is ready again. The box under the button now only shows the quote's terms.
  - **The profile page** (`web/src/profile/`, at `#profile`), opened from the wallet menu's "Your profile" button:
    - The top: "Back to trading", your wallet's icon and short address with a Copy button, and what you hold in all, in dollars.
    - Two groups, side by side from 1024 px and stacked below that, each with its own dollar total. "In your channels", which you trade with, holds your side of the cWBTC and CKB channels, with "Withdraw to my wallet" right under them. "In your JoyID wallet", where a withdrawal lands, holds its cWBTC, plain CKB, the CKB held with the cWBTC and the CKB in its other cells (D30, D31). Once no channel is open, "Your node's CKB" (D30) sits under the channels.
    - The Withdraw button is always there. With no open channel it's greyed out, with "Nothing to withdraw: you have no open channels." just before it. The trading page keeps the market, "Your channels", the trade card and setup; while a withdrawal is closing the channels, its progress still takes the trade card's place there.
- **Why:** Felix, 2026-12-14, after his run on the live site:
  - The swap's steps and "Swap complete." showed in the box under the button, often below the screen, and didn't say what the trader got.
  - Balances and withdrawing are about the trader's own account, not the trade, so they go on a profile page reached from the wallet menu. A first try put the balances inside the menu itself; Felix rejected it for a page of its own ("i should have a profile page").
  - The first profile page only stacked the old balances and Withdraw cards in one narrow column. Felix asked whether that was the best design; it wasn't. Its Withdraw card disappeared with no open channel, it didn't show whose profile it was, and Withdraw sat apart from the channel balances it moves.
- **How:**
  - The modal is the browser's own `<dialog>`, opened with `showModal()`, which gives the backdrop, focus handling and Esc. While the swap runs, `closedby="none"` (Chromium, D23) and a `cancel` guard keep it open. Scrolling over it doesn't scroll the page.
  - The balances are worked out in `holdings/balances.ts`, with tests; `profile/HoldingGroup.tsx` shows one group. The withdraw steps (`withdraw/WithdrawSteps.tsx`) have no card of their own, so the profile page puts them inside the channels group; `WithdrawCard.tsx` wraps them in a card for the trading page. The greyed-out button is `disabled`, not `aria-disabled`, since the line before it says why (Modern Web Guidance's accessibility guide).
  - The Copy button (`ui/CopyButton.tsx`) is shared by the profile page and the wallet menu, as in Modern Web Guidance's copy-button guide: the Async Clipboard API writes, a status line beside the button says "Copied." or "Couldn't copy." and clears after 2 s, and the button is never disabled.
  - The page choice lives in the address's hash (`page/use-view.ts`): `#profile` shows the profile page and any other hash the trading page. No router package or server setup is needed, and the browser's Back button moves between the two. "Back to trading" links to `#top`, which also scrolls to the top.
- **Checked:** lint, typecheck, 150 tests (4 for the modal's wording, 4 for the balance groups) and the build. On temporary test pages in the in-app browser, since it no longer runs the full app (it isn't cross-origin isolated):
  - The modal's steps, result line and failure message showed correctly; Esc during the swap was ignored; Done closed it and reset the trade card.
  - The wallet menu's "Your profile" button opened the profile page and closed the menu; "Back to trading" and the browser's Back button both worked.
  - The redesigned page, at 1280 px and phone width: the top, the wallet group's four lines and totals, and the channels group's "Couldn't read your channels" note (the test page has no node). The greyed-out Withdraw was checked on a copy of its markup with zero channel balances, not on the real component, since the channels can't be read there. The Copy button's failure message showed; that browser refuses clipboard writes, so "Copied." wasn't seen.
  - **Not checked:** a real swap in the modal, and Esc after a swap ends. In that browser Esc closed the modal, but no `close` event arrived, even for a plain dialog, so the trade card's reset after Esc is unconfirmed. Felix checks both in Chrome on the live site, with the profile page's real channels, a withdrawal and the Copy button.
- **Sources:** Modern Web Guidance's `dialog`, `platform-controls-dismiss-dialog`, `prevent-page-scroll-under-modal-dialog`, `copy-button` and `accessibility` guides (`npx modern-web-guidance retrieve`), read 2026-12-14.
- **Decided:** 2026-12-14, by Felix ("Yes, build it"; the profile page in his own words; "Yes, redesign it").

### D35. The page on a phone: seven layout fixes (P1-7 follow-up)
- **What:** Felix asked for every part of the page, the wallet menu included, to be checked at phone width. At 375 px (and 360 px for common Android phones) six things were wrong and are fixed:
  - **The wallet menu** ran off the screen's left edge, cutting off the wallet's name, the address and "Copy address". It lined up with the wallet button's right edge, which isn't at the screen's edge on a phone. Now, when it would run off, it spans the screen with 16 px on each side (`position-try-fallbacks` in `page/wallet.module.css`). On a laptop it hangs under the button as before. (D29 said that without anchor positioning the menu would show in the middle of the screen; it wouldn't, but the app only runs in Chromium, which has it. The comment is corrected.)
  - **"Your channels"** was a table wider than the screen, with "Split" and "Status" hidden off to the right. Where it's narrower than its columns, each channel is now a block of labelled lines ("Your side", "Maker's side", "Split", "Status") instead (`holdings/holdings.module.css`).
  - **The trade card's amounts** ended in "…" for small cWBTC amounts, such as 0.00000026. That happened on a laptop too: at 46 px that amount needs 261 px and has 237. The size now follows the box's width (24 to 46 px), so it's about 28 px on a phone and 35 px on a laptop, and the amount fits.
  - **The chart's times** wrapped onto two lines ("11:00 / PM"). They stay on one line, and on a phone only the first, middle and last of the five show.
  - **The phone's "Buy or sell" button** showed during a withdrawal, when there's no trade card for it to jump to. It's hidden then (`App.tsx`).
  - **The profile page's address** and its Copy button now share one line on a phone: the wallet's icon is hidden there (the header's wallet button already shows the wallet), and the Copy button's status takes no room until it says something.
  - **The floating "Buy or sell" button** covered the bottom of the trade card ("Maker's spread", "You will receive") while you were looking at it. Felix chose to hide it while any of the trade card is on screen ("Yes, hide it"). The card has a named view timeline, and the button runs a scroll-driven animation on it that hides it with no movement (`page/page.module.css`, `trade/trade.module.css`; Modern Web Guidance's scrollytelling guide). It's behind `@supports`, so a browser without scroll-driven animations keeps the button. The animation is written as separate properties: in the `animation` shorthand, CSS modules read `auto` as an animation name and broke the rule.
- **Not changed, for Felix to decide:** on a phone the maker's pill is a dot with no words, next to the wallet button's own green dot (D29: both labels are for screen readers only there).
- **How it was checked:** the real page ran in the in-app browser at 375 px, 360 px and 1280 px, on a temporary test server that swapped the node, wallet, channels, quote, swap and withdraw hooks for sample data (deleted afterwards). Every state was looked at: no wallet, each setup step, ready, a quote, a swap running and stopped, a withdrawal, the maker away, and the profile page with and without channels. After the fixes, nothing is wider than the screen in any of them. The "Buy or sell" button showed with the card below the screen, hid once the card's top came on screen and stayed hidden down to the page's end; after pressing it with the keyboard, the next Tab went to "Buy" in the trade card. Lint, typecheck, 150 tests and the build pass. Not checked on a real phone.
- **Sources:** Modern Web Guidance's `viewport-aware-dropdowns`, `responsive-table`, `fluid-scaling`, `scroll-position-aware-elements` and `scrollytelling` guides (`npx modern-web-guidance retrieve`), read 2026-12-14.
- **Decided:** 2026-12-14, by Felix ("check every other component and make sure it looks good on mobile phone including the wallet dropdown"; "Yes, hide it" for the "Buy or sell" button).

### D36. The server maker drops an unfinished channel opening after 30 minutes (P1-3 W4 follow-up)
- **What:** `funding_timeout_seconds: 1800` in `nodes/server-maker/config.yml`. Fiber's default is 86,400 s, one day (config reference, `fiber.funding_timeout_seconds`).
- **Why:**
  - While a trader's channel opening is unfinished, the maker keeps the plain CKB cell it set aside for it, and Fiber's picker skips held cells (D26). The server maker has ten 1,000 CKB cells, so ten openings left unfinished (JoyID closed, the page reloaded, the connection lost) would stop every new trader from opening a channel for a day. One stuck opening already blocked a second on 2026-12-11 (W4).
  - A trader has 5 minutes to sign in JoyID (`external_funding_timeout_seconds`, default 300 s, which the app keeps). 30 minutes is six times that.
- **Why it's safe:** the docs only say what the timer does on the node that opened the channel: it stops once the signed transaction is submitted (External Funding). For the maker's side, Fiber v0.10.1's source: `can_abort_funding_on_timeout` lets the timer cancel an opening only in `NegotiatingFunding`, `CollaboratingFundingTx` or `SigningCommitment`, or in `AwaitingTxSignatures` before the maker has sent its own funding signatures. After that the funding transaction could reach the chain, and the timer is off. So it can't cancel a channel that's being funded, and ready channels aren't affected.
- **Not changed:** the Mac's development maker (`nodes/maker/config.yml`) keeps the default.
- **Checked so far:** fnn v0.10.1's `--help` lists the setting (`--fiber-funding-timeout-seconds`, env `FIBER_FUNDING_TIMEOUT_SECONDS`), and the edited file parses with 1800 under `fiber`. Live on the server maker since 2026-12-14: Felix copied it to `~/fiber-node/config.yml`, which the container reads, and restarted it; the node came back with 6 peers and no errors. The timeout itself hasn't been seen firing yet.
- **Sources:** https://www.fiber.world/docs/operate/config-reference (Channel), https://www.fiber.world/docs/build/sdk/wasm-node (External Funding); Fiber v0.10.1 source, `crates/fiber-lib/src/fiber/channel.rs` (`can_abort_funding_on_timeout`, `has_funding_timeout_elapsed`).
- **Decided:** 2026-12-14, by Felix ("okay work on it").

### D37. The Lightning leg stays on the roadmap (P2-1)
- **What:** nothing is built for P2-1 before the hackathon. Quest field 14 describes how Oppalix would use a Cross-Chain Hub (CCH).
- **What the check found** (2026-12-15, from the docs and source; nothing installed):
  - The hub swaps wrapped BTC on CKB for BTC on Lightning, in both directions, and is built into `fnn` (turned on with `cch` in `services`). cWBTC fits: the hub needs a wrapped BTC token with 8 decimals.
  - There's no public hub on Testnet, so we'd run our own: an LND node on the VM, with its own wallet and seed, test Bitcoin from a faucet and a Lightning channel to another node.
  - Fiber Testnet accepts only Bitcoin testnet Lightning invoices (`lntb…`), not signet (`cch/actor.rs`, v0.10.1, lines 969–978). LND's sample config warns that few nodes serve its light client (neutrino) on testnet.
  - Few testers have a testnet Lightning wallet, so a demo would need a second Lightning node of ours as the "user".
  - The docs call the hub a prototype ("Future Prospects").
  - About 3 days, with steps that depend on outside services (faucets, sync peers, a Lightning peer).
- **Why roadmap only:** it means building and running infrastructure, and Oppalix is the app. Felix: "this was not an infrastructure hackathon".
- **How Oppalix would use a hub:**
  - **Send to Lightning:** the trader pastes a Lightning invoice. The hub's `send_btc` answers with a cWBTC invoice for the amount plus its fee, under the same payment hash. The trader's browser node pays it through the cWBTC channel it already has, and the hub pays the Lightning invoice. Either both settle or neither does.
  - **Receive from Lightning:** the browser node makes a cWBTC invoice with a sha256 hash. The hub's `receive_btc` answers with a Lightning invoice that anyone can pay from a Lightning wallet, and the cWBTC arrives in the trader's channel.
  - The hub can be our maker itself, or one run by someone else that our maker has a channel to.
  - Oppalix's swaps already hash their secret with sha256 (`swap/protocol/secret.ts`), the hash the hub requires for LND.
- **Sources:** https://www.fiber.world/docs/res/cross-chain-htlc, https://www.fiber.world/docs/api-reference/cross-chain/cch, https://www.fiber.world/docs/quick-start/network-resources, https://www.fiber.world/docs/res/high-level (Future Prospects), https://www.fiber.world/docs/operate/config-reference (`cch`); Fiber v0.10.1 source `crates/fiber-lib/src/cch/actor.rs` and `config.rs`; LND's `sample-lnd.conf` (main branch) and release v0.21.8-beta. Not read: LND's own documentation site.
- **Decided:** 2026-12-15, by Felix ("Yes, roadmap only").

### D38. A landing page at the site's root, and the app at /app/
- **What:** https://oppalix.felabs.dev shows a landing page, and the app moved to `/app/`. Vite builds two pages (its "Multi-Page App" guide): `web/index.html` with `src/landing/`, and `web/app/index.html` with the app's `src/main.tsx`. `vite.config.ts` lists both in the top-level `input`, which Vite uses in dev and in the build.
- **Why:** a first-time visitor used to land straight in an app that starts a Fiber node and asks for a wallet. The landing page explains Oppalix first and loads about 9 kB of its own JavaScript plus 73 kB (gzipped) shared with the app; the app's 7.8 MB (gzipped) loads only at `/app/`.
- **What's on it, top to bottom:**
  - The headline and "Open the app", next to the live market: the price, its 24h change and chart, from the swap service's `/prices` routes through the app's own `market/` hooks and `PriceChart` (D17).
  - Speed or safety, from Felix's pitch deck: a centralized exchange, an on-chain exchange and Oppalix compared on speed, who holds the funds and the cost of a trade.
  - "What happens in those two seconds": a buy's five steps in the swap window's own words and look (`swap-dialog/`), ticking off over 2.1 s once the card is on screen. Only the total is measured (2.10 to 2.63 s on the live server, D22); the gaps between steps are spaced for the eye. With reduced motion the steps show as done at once.
  - The demo video, as a picture that opens it on YouTube, then three steps to start, then the footer with the GitHub link.
- **Traders keep their node:** the browser node's keys (local storage) and state (IndexedDB) belong to the site, not the page's path, so moving the app to `/app/` doesn't lose anyone's node or channels.
- **Headers:** `public/_headers` still sends the isolation headers on every path (D23), the landing page included.
- **Sources:** https://vite.dev/guide/build ("Multi-Page App") and https://vite.dev/config/build-options (`build.rolldownOptions`), both for Vite 8.4.2; Vite 8.4.2's own types for the top-level `input` ("Paths are resolved relative to the project root").
- **Decided:** 2026-12-18, by Felix: a landing page in the same project, then "Yes, rebuild it" for this version after the first plain one.

## Open decisions

| # | Decision | Options | Notes |
|---|---|---|---|
| ~~O1~~ | ~~Swap service language~~ | Decided: TypeScript (D11) | |
| ~~O2~~ | ~~Web app framework and build tool~~ | Decided: Vite + React + TypeScript (D20) | |
| ~~O3~~ | ~~Swap service storage~~ | Decided: append-only log file (D16) | |
| ~~O4~~ | ~~Price source for quotes~~ | Decided: Binance's public market data (D17) | |
| ~~O5~~ | ~~How browser traders reach the maker~~ | Decided: our own `/wss/` endpoint behind a Cloudflare tunnel (D21), hosted on a Google Cloud free-trial VM (D22) | |
| ~~O6~~ | ~~`store_sync_writes` on the maker node~~ | Decided 2026-12-13 by Felix, with the server config: on for the server maker, which holds traders' channel funds (`nodes/server-maker/config.yml`, D5). The Mac's development nodes keep it off | On protects recent channel writes after a crash, but lowers throughput |
| ~~O7~~ | ~~Email sign-in (proposal)~~ | Removed for now by Felix, 2026-12-12: not part of the core flow (P1-4) | Research notes, if it comes back. Goal: easier onboarding for users without a wallet. Not covered by the Fiber or Nervos docs. Constraint: users must keep control of their keys, or Oppalix becomes custodial. The documented no-seed-phrase options are passkeys and passwords ([fiber-pay](https://www.fiber.world/docs/build/community-sdk/fiber-pay), community-maintained; v0.3.1 declares Fiber JS 0.9.x) |
