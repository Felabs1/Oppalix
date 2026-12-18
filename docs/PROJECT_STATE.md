# Project state

**Last updated:** 2026-12-18

## Implemented

**P0-1: two Fiber nodes on CKB Testnet.** Verified 2026-12-10:

| Check | Maker | Trader |
|---|---|---|
| `fnn` version | 0.10.1 | 0.10.1 |
| RPC / P2P | `127.0.0.1:8227` / `0.0.0.0:8228` | `127.0.0.1:8237` / `127.0.0.1:8238` |
| Pubkey | `02d42789…521d2686` | `03c8093c…ee8f9f10` |
| cWBTC in `udt_cfg_infos` | yes | yes |
| Key file | encrypted on first start | encrypted on first start |
| Testnet balance | 100,200 CKB, 100 cWBTC | 100,200 CKB, 100 cWBTC |
| Peers | the trader, plus 2 Testnet bootnodes | the maker, plus 2 Testnet bootnodes |

- The trader reached the maker with `connect_peer` and `save: false`, so this link isn't saved. Repeat the connect after a restart.
- Neither node's log shows a warning or error.
- Files: [scripts/install-fnn.sh](../scripts/install-fnn.sh), [scripts/start-node.sh](../scripts/start-node.sh), [nodes/maker/config.yml](../nodes/maker/config.yml), [nodes/trader/config.yml](../nodes/trader/config.yml), [.gitignore](../.gitignore).

**P0-2: two channels between the maker and the trader.** Verified 2026-12-10. Both are `ChannelReady` and public.

| Channel | Opened by | Funding | Spendable now | Channel ID | Funding tx (block) |
|---|---|---|---|---|---|
| CKB | trader | 1,000 CKB from the trader, plus 100 CKB auto-added by the maker | trader 900 CKB, maker 0 | `0x2e45af24…97756dc2` | `0x0b73ff51…62c2b574` (23335547) |
| cWBTC | maker | 50 cWBTC from the maker, plus a 185 CKB reserve from each side | maker 50 cWBTC, trader 0 | `0x405123fe…169b2ccf` | `0xce31796e…0cb5b6a7` (23335563) |

- On-chain after opening: maker 99,985 CKB and 50 cWBTC; trader 99,015 CKB and 100 cWBTC. The two funding transactions cost 0.0000188 CKB in fees in total.
- The maker's total includes a **70 CKB deposit from an outside address**. It's harmless: receiving CKB gives the sender no access to the maker's key or funds. The maker node spent that cell as one input of the cWBTC funding transaction.
  - Transaction `0xe70158dc…cfe74a06d`, block 23334895, at 01:21 EAT on 2026-12-10. The sender's lock args are `0xf12e081680572cafba18987e672384460e831ddf`.
  - The sender is a brand-new address. Two minutes earlier it received 10,000 CKB from the Nervos faucet (the same faucet address that funded our nodes), and it has made no other transaction.
  - It isn't one of the `ckb-cli` accounts on this Mac, and nothing we ran sent it. At that moment the nodes were still waiting for their key passwords.
  - Who sent it is unknown. The maker's address has never been in this repo. Our guess, not confirmed: someone saw it in the faucet's public transactions on the Testnet explorer.
- Each funding transaction logged one `WARN … already in pool` on the maker. The docs don't mention this message. Our reading: the node submitted a transaction the CKB mempool already had. Both transactions were committed and both channels reached `ChannelReady`, so it did no harm.

**P0-3: the swap protocol, success path.** Verified 2026-12-10 with `npm run swap` ([swap/cli/run-swap.ts](../swap/cli/run-swap.ts)):

| Run | Settings | Result |
|---|---|---|
| 1 | Default locks | Swap completed in 1.1 s. But it showed the CKB payment locked for about 7 days, not the 6 h we expected |
| 2 | `final_tlc_expiry_delta` set | **Stopped by the new lock check:** outgoing 7,360 min against incoming 9,960 min. Both invoices cancelled, both payments returned |
| 3, 4 | `tlc_expiry_limit` caps (D13) | Swap completed in 1.08 s. Locks exactly 960.0 min (CKB) and 400.0 min (cWBTC), the same on both runs |

- Every completed swap moved exactly 10 CKB trader → maker and 0.1 cWBTC maker → trader. The routing fee was 0, because the channels are direct.
- Channels now: CKB channel trader 870 / maker 30; cWBTC channel maker 49.7 / trader 0.3. No payment is still held, and on-chain balances didn't change.
- Checks: `npm run typecheck` is clean, and `npm test` passes 23 of 23.
- **What the runs taught us** (see ARCHITECTURE.md, "Timing"):
  - Fiber's default payment hash is blake2b, so both invoices must set SHA-256 (D12).
  - Every payment lock gets a random privacy padding of at least 4 h, up to 14 days by default. That's in Fiber's source, not the docs. The fix is to cap every lock with `tlc_expiry_limit` (D13).

**P0-4: the swap's failure paths.** Done: A, B and D verified 2026-12-10, C on 2026-12-11:

| Test | Result |
|---|---|
| Probe: hold invoice with a 2 min expiry, paid, then left | 90 s after expiry: still `Received`, payment still held, and `settle_invoice` was **accepted**. The docs' Hold Invoice page says the hold ends at the invoice's expiry; v0.10.1 doesn't do that once the payment has arrived (source: `network.rs`) |
| Success run with the new locks (D13) | 1.09 s. Trader's lock 1,020.0 min, maker's deadline 840.0 min, cap 419 min, maker's lock 400.0 min |
| A: maker stops after the trader settled | `recover` checked `sha256(P) == H` and settled in 0.25 s |
| B: maker stops after the trader paid | `recover` cancelled; trader's payment `Failed (InvoiceCancelled)` at once, CKB back |
| Maker stops before the trader paid | `recover` cancelled the `Open` invoice |
| C: trader never settles after the maker paid | Started 20:22 UTC. At about 00:22 UTC, 160 min before the maker's 03:02 UTC lock ended, the trader's node failed the held cWBTC back (`ExpiryTooSoon`). `recover --watch` then cancelled the maker's invoice, and the trader's CKB came back (`Failed (InvoiceCancelled)`). Balances unchanged: nobody got both assets |

- In C, the trader's own invoice still shows `Received` after its payment was failed back. With no TLC left it can't be settled; it is the trader's side, which stopped on purpose.
- After a payment fails back, both nodes can still list its TLC as `RemoveAckConfirmed` for a while. The docs say that state is safe to remove, so `recover` and `status` ignore it.
- The trader's own invoice stays `Open` until its 1 h expiry after a failed swap. Harmless; `trade.ts` (P0-6) now cancels it when a swap stops before `P` is revealed, and the browser app must do the same (P1-3).
- The success, A, B and step-4 runs were repeated after each code refactor (D15) with identical results.
- Channels now: CKB trader 810 / maker 90; cWBTC trader 1 / maker 49, which still includes scenario C's held 0.1 cWBTC on the maker's side.
- Checks: `npm run typecheck`, `npm run lint` and `npm test` (41 of 41) are clean.

**P0-5 (2026-12-11):** swap state is kept in an append-only log file (D16), and prices come from Binance's public market data (D17). Both were built in P0-6.

**P0-6: the swap service.** Verified 2026-12-11 on Testnet with `npm run service` and `npm run trade` (D18). Prices were live, about 30.7 to 31.0 million CKB per BTC.

| Run | What | Result |
|---|---|---|
| 1 | Success, up to 10 CKB | 9.92306485 CKB for 32 cWBTC units; 1.1 s; balances moved exactly as quoted |
| 2 | Start a swap with a quote 31 s old | 410, "this quote has expired" |
| — | 0.5 CKB; a pubkey with no channels; an unknown hash | 400, 409, 404 |
| 3 | The trader never pays (`--no-pay`) | The service cancelled its invoice when the 60 s window ended; the trader cancelled its own |
| 4 | Service stopped 3 s after creating its invoice, restarted at once; the trader paid at 25 s | "1 resumed"; paid out and completed; balances exact |
| 5 | Service stopped after paying out; the trader settled while it was down; restarted 35 s later | "1 resumed"; it saw the payment `Success`, checked `P` and settled; balances exact |
| Probe | `send_payment` again on run 1's completed hash | Refused: `Payment session already exists … status: Success`. Nothing moved |
| Repeat | `npm run swap`, then `STOP_AFTER=7` and `STOP_AFTER=5` with `recover`, after the maker's step 6 was split | Same results as P0-4 (1.1 s; settle; cancel) |

- The first attempt at run 1 was refused with HTTP 400: the API's check on the trader's invoice address was too strict (it expected `fibt1…`). Fixed to accept any `fibt…` address; the node's `parse_invoice` does the real check.
- Not tested live: the `alert` path, where `paying_out` is logged but the node has no payment. `nextStep`'s unit test covers it. Producing it live needs a stop between writing that line and calling `send_payment`, a few milliseconds apart.
- After `swap/` was split into six folders (D15), `npm run swap`, `STOP_AFTER=5` with `status` and `recover`, and one trade through the service gave the same results.
- The log holds 5 swaps (4 completed, 1 cancelled) and none unfinished.
- Channels now: CKB trader 740.83 / maker 159.17; cWBTC trader 1.30000125 / maker 48.69999875. The only payments still held are scenario C's.
- Checks: `npm run typecheck`, `npm run lint` and `npm test` (58 of 58) are clean. Every code file is under 150 lines except `run-swap.ts` (D15).

**P0-7: measuring swaps.** Done 2026-12-11. All swaps spend 1 CKB and go through the service (D19); raw timings are in `data/measure-*.json`.

First run, with `npm run measure -- --sequential 20 --bursts 10,25,50,125,130`:

| Round | Completed | Duration | Swaps/s | Median | p95 | Stuck in step 6 | Most held at once (estimate) |
|---|---|---|---|---|---|---|---|
| 20 one after another | 20 of 20 | 17.10 s | 1.17 | 0.80 s | 1.06 s | 0 | 1 |
| Burst of 10 | 10 of 10 | 1.13 s | 8.87 | 0.91 s | 1.13 s | 0 | 10 |
| Burst of 25 | 25 of 25 | 21.69 s | 1.15 | 1.23 s | 1.38 s | 1 | 25 |
| Burst of 50 | 50 of 50 | 15.91 s | 3.14 | 1.37 s | 15.79 s | 8 | 49 |
| Burst of 125 | 125 of 125 | 9.18 s | 13.61 | 2.92 s | 3.77 s | 3 | 65 |
| Burst of 130 | 130 of 130 | 61.52 s | 2.11 | 2.97 s | 4.09 s | 5 | 73 |

After the step-6 fix, with `--bursts 50,125 --held 126`, then `--held 126` again from clean channels:

| Round | Completed | Duration | Swaps/s | Median | p95 | Failed |
|---|---|---|---|---|---|---|
| Burst of 50 | 50 of 50 | 2.15 s | 23.21 | 1.60 s | 2.12 s | 0 |
| Burst of 125 | 125 of 125 | 3.88 s | 32.26 | 2.34 s | 3.67 s | 0 |
| Held round of 126 | 92 of 126 | 4.61 s | 19.96 | 4.06 s | 4.61 s | 34: the trader's `send_payment` refused, "no path found" |
| Held round of 126, 0 TLCs at the start | 91 of 126 | 10.18 s | 8.94 | 8.95 s | 10.08 s | 34 as above; 1 where the maker's payout was refused the same way |

- **Every round ended clean.** No TLC was left held, the service's stages matched, and the trader's balances moved by exactly the quoted totals. Nobody got both assets in any failure.
- **Step-6 bug, found and fixed.** In the first run, 17 swaps took 6 to 60 s: after paying out, the service waited for its cWBTC TLC to show, but the trader had already settled it. Since a round lasts as long as its slowest swap, these set the swaps/s of the 25, 50 and 130 rounds. The service now also stops waiting once the payment has finished (D18). Afterwards, no swap stuck, and the 125 burst went from 13.6 to 32.3 swaps/s.
- **Fiber settled those 17 swaps itself (v0.10.1 source).** When the trader settles, the maker's node stores `P` (`channel.rs`), and every 60 s its `CheckChannels` timer settles any held invoice whose `P` it knows (`retry_hold_tlc_sets`, `network.rs`). All 17 were settled at `hh:mm:29.87`, in batches exactly 60 s apart.
- **The real limit is about 90 payments in flight per channel, not 125 (v0.10.1 source, `graph.rs`).**
  - **The cap:** a node's pathfinding multiplies a channel's chance of success by 0.95 for each payment it still has pending over that channel, and skips the channel below 1% (`DEFAULT_MIN_PROBABILITY`). 0.95^90 is under 1%, so the next payment gets "no path found" at once.
  - **Observed:** we saw 91 or 92 held together, on both channels: the trader's CKB payments and the maker's payouts. The one or two over 90 are probably payments started at the same moment; that part isn't verified.
  - **The 125 TLC limit:** `max_tlc_number_in_flight` is never reached this way.
  - **Ruled out:** leftover TLCs from the previous round. Fulfilled TLCs do still count toward the 125 limit until the channel drops them (`is_fail_remove_confirmed` only excludes failed ones), but the rerun from 0 TLCs gave the same result.
- **Failure mode past the limit is safe.** A refused trader payment stops the swap at once: the trader cancels its own invoice, and the service cancels its invoice when the 60 s window ends. A refused payout leaves a `Failed` payment on the maker's node; the service cancelled 5 s later, and the trader's CKB came back.
- **Bursts don't fill the channel.** The service starts swaps one at a time, so early swaps finish while later ones start. A held round (D19) keeps them in flight together.
- **Where the time goes:** paying out takes about 0.5 s and settling about 0.25 s, mostly polling (D19). Quote and start grows with the burst: a median of 28 ms one at a time, 1.6 s for 125 at once.
- **Liquidity used:** the trader has paid 618.5 CKB in all P0-7 runs, so its side of the CKB channel is down to 105.71 CKB. More swaps need CKB moved back to the trader's side.
- The log holds 803 swaps (732 completed, 71 cancelled) and none unfinished.
- Channels after P0-7: CKB trader 105.71 / maker 794.29; cWBTC trader 1.50001948 / maker 48.49998052. No TLCs held.

**P1-2: hold invoices in fiber-js v0.10.1.** Checked 2026-12-11, by reading the source and one swap on Testnet.

- **The source:** at tag `v0.10.1`, the same commit as the npm package (`d9b6bbd`).
  - **The typed API can't make or settle a hold invoice.** `newInvoice`'s type requires `payment_preimage` and has no `payment_hash`, and there's no `settleInvoice` method. 0.11.0-rc2 is the same.
  - **The WASM build underneath can.** It uses native `fnn`'s invoice handler, where both fields are optional, and it exports `settle_invoice`, which fiber-js's public `invokeCommand` could reach. We don't rely on that.
  - **Confirmed by an answer I received on 2026-12-14:** fiber-js supports it, with no `settleInvoice` wrapper yet; call `fiber.invokeCommand("settle_invoice", [{ payment_hash, payment_preimage }])` directly. Nothing changes for Oppalix: the browser trader still needs no hold invoice (D3).
- **The decision:** the browser trader uses an ordinary invoice created with `P`; only the maker keeps a hold invoice (D3). Fiber's source checks token, amount, hash algorithm, lock time and that the invoice is open before such an invoice settles.
- **The test:** a scratchpad script (not in the repo) ran one swap through the running service with an ordinary trader invoice. The trader never called `settle_invoice`.

| Check | Result |
|---|---|
| Service accepts the ordinary invoice | yes; started the swap at 0.06 s |
| Trader's invoice | `Open` → `Paid` 0.5 s after the trader paid, with no `Received` step |
| Trader's CKB payment | `Success` at 0.84 s: the maker settled with the revealed `P` |
| Service | `completed`, "settled with the secret the trader revealed" |
| Balances | trader −0.72367303 CKB, +0.00000002 cWBTC: exactly the quote |
| TLCs left | none |
| Cancelling an unused ordinary invoice | `Open` → `Cancelled` |

- Channels now: CKB trader 104.98 / maker 795.02; cWBTC trader 1.5000195 / maker 48.4999805. No TLCs held.

**P1-3 S1: can a trader accept a cWBTC channel without CKB of its own?** Tested 2026-12-11 on Testnet with the native nodes, from a scratchpad script (not in the repo). No: the accepting side always pays its reserve. Felix chose option A (D24).

- **The test:** the maker opened a one-way, private 1 cWBTC channel to the trader. The trader accepted with funding 0 and the maker's lock as its shutdown script, standing in for a wallet. Then the maker closed it cooperatively.

| Check | Result |
|---|---|
| Open, then `ChannelReady` on both nodes | after 89 s; both report one-way and private |
| Funding transaction `0x7c5c2145…` | channel cell 370 CKB + 1 cWBTC. **The trader put in 185 CKB** (98,814.99999 → 98,629.99999), like the maker |
| Close, started by the maker | committed after 113 s (`0xbb4e97a2…`) |
| Where the trader's side went | 185 CKB to the shutdown script the trader named, not to its node key |
| Where the maker's side went | 1 cWBTC + 184.99999225 CKB back to the maker; the maker paid the closing fee |
| Swap over the one-way channel | skipped: the premise failed, and with two cWBTC channels between the same nodes the service would use whichever it finds first |

- **The docs disagree.** The one-way channel page says the acceptor "does not contribute any funds". In the source, `accept_channel` (`network.rs`) always adds the acceptor's reserve, at v0.10.1 and v0.11.0-rc2.
- **Also found (fiber-js v0.10.1 source, `wasm-lib.rs`):** without `ckbSecretKey`, the browser node makes a new random CKB key on every start and doesn't keep it. Under D24 the app stores its own.
- **Side effect:** the trader's 185 CKB reserve now sits at the maker's address. Both are our test keys.
- The original channels are unchanged: CKB trader 104.98 / maker 795.02; cWBTC trader 1.5000195 / maker 48.4999805.

**P1-3 W1: the `web/` scaffold.** Done 2026-12-11.

- **What it is:** Vite 8.4.2, React 19.3.1 and TypeScript, in `web/` with its own `package.json`. Six packages are pinned exactly; with their dependencies that's 49 packages and 43 MB, installed without install scripts. The root `typecheck` and `lint` now cover `web/`.
- **Isolation:** the dev and preview servers send the docs' entry headers on every page: `Document-Isolation-Policy: isolate-and-credentialless` and `Cross-Origin-Resource-Policy: cross-origin`. The app checks `crossOriginIsolated` first and shows a "use Chrome or Edge" notice where it's false (D23).

| Check | Result |
|---|---|
| Headless Chrome 158, fresh profile | isolated: the app screen shows |
| The Claude app's built-in browser (Chromium 156) | both headers arrive and the page is a secure context, but it isn't isolated, so the notice shows. Browser tests from W2 on use real Chrome |
| Production build | 219 kB of JavaScript, 69 kB gzipped |
| Typecheck, lint, tests | pass; 70 of 70 tests |

**P1-3 W2: the browser Fiber node.** Done 2026-12-11. The page starts fiber-js 0.10.1 and connects it to our maker.

- **Package:** `@nervosnetwork/fiber-js` 0.10.1, pinned, installed without install scripts. The app now has 58 packages, 79 MB.
- **Config:** `web/public/fiber-testnet.yml` is the native trader's v0.10.1 Testnet template, changed for a browser:
  - no announced address and no bootnodes (theirs are `/tcp/`, which a browser can't dial);
  - nothing accepted automatically: `auto_accept_channel_ckb_funding_amount: 0`, and cWBTC has no `auto_accept_amount` (source: `config.rs`, `contracts.rs`).
- **Keys (D24):** the node key and the CKB key are made once with `randomSecretKey()` and stored in the site's local storage, unencrypted for now. The database prefix is `oppalix-testnet`.
- **One tab at a time:** a Web Lock stops a second tab from opening the same node database, which the docs warn against.
- **The maker:** its pubkey is built into the app. The app dials `/ip4/127.0.0.1/tcp/8228/ws` and only counts the maker as connected once the node's peer list shows that pubkey.

| Check (headless Chrome 158, throwaway profile) | Result |
|---|---|
| Start | version 0.10.1, build `d9b6bbd` (the npm package's commit) |
| Connected to the maker | after 3 to 4 s |
| Reload | same node ID; the database was reused |
| A second tab | refuses: "Oppalix is already open in another tab"; the first stays connected |
| The community example's `initSync` patch | not needed: npm 0.10.1 doesn't contain the patched line, and only logs a harmless deprecation warning |
| CKB RPC from the page | `testnet.ckbapp.dev` and `testnet.ckb.dev` both allow any origin (CORS `*`) |
| Production build | 16.8 MB of JavaScript, 7.5 MB gzipped: fiber-js inlines its WASM. For P1-7: the docs suggest loading the node lazily |
| Typecheck, lint, tests | pass; 75 of 75 tests (5 new, for the keys) |

**P1-3 W3: wallet connection through CCC.** Done 2026-12-11.

- **Package:** `@ckb-ccc/connector-react` 2.3.1, pinned. It brings in 313 more packages, including libp2p for CCC's relay feature, which we hide. The app now has 371 packages, 297 MB on disk; the main bundle grew by about 1 MB.
- **npm audit:** 22 high and 3 low findings.
  - All 22 high trace back to one advisory in `ws` (a memory-exhaustion DoS), a Node.js WebSocket library pulled in through `ethers`. `ethers` swaps it for the browser's own WebSocket in browser builds, so it shouldn't reach traders.
  - The 3 low are one `elliptic` advisory, under JoyID's SDK.
  - npm's only fix is downgrading the connector to 1.1.9, so we don't apply it.
- **Setup:** Testnet only (D2), JoyID only, following the Nervos docs' CCC React example. The Provider's options come from the package's types.

| Check | Result |
|---|---|
| Headless Chrome: page, node, maker | still isolated; connected after 4 s |
| Wallet picker | offers exactly one wallet: "JoyID Passkey" |
| Connecting a real JoyID wallet | works: Felix connected his JoyID in his own Chrome, and the page showed its Testnet address and CKB balance |
| Typecheck, lint, tests, build | pass; 75 of 75 tests |

**P1-3 W4: the CKB channel, funded and signed by JoyID.** Done 2026-12-11, on the third attempt (D25).

- **Flow** (fiber.world External Funding): the browser node calls `openChannelWithExternalFunding` with the wallet's lock as funding lock and shutdown script; JoyID signs the witnesses in its own click (popups need a click); the app checks the hash is unchanged, then calls `submitSignedFundingTx`.
- **Maker side:** it auto-accepts CKB channels from 100 CKB of spendable funding and adds its own 100 CKB reserve (`node_info`), so the app asks for at least 200 CKB.
- **First Testnet attempt, 17:27 UTC:** channel `0xfcdeadd4…6215`. JoyID signed and the transaction was submitted, but CKB rejected funding transaction `0x48663f92…48b4`: "Resolve failed Unknown(OutPoint(0x4a596d31…ffb4d9 index 1))". That cell dep was JoyID's contract cell as listed in CCC 2.3.1, already spent: JoyID upgrades its contract cells in place (type-id). Nothing left Felix's wallet, but the opening is stuck in `AwaitingChannelReady`, and the maker re-sends the transaction every minute.
- **Fix:** `walletFundingLock` now resolves JoyID's cell deps through their type-id (`client.getCellDeps`) and checks each one is live before anything is signed. Checked from Node: CCC's five built-in deps resolve to five live cells, two of them different from the built-in list.
- **New:** while a channel isn't ready, the page asks CKB about the funding transaction every 10 s, using the same RPC node as the browser's Fiber node (a node only remembers transactions it rejected itself). If CKB rejected it, the page shows why and offers "Cancel this opening": one JoyID-signed transaction that moves all the wallet's plain CKB cells back to its own address, which spends the funding inputs.
- **Second bug, found when Felix saw no cancel button:** CCC's `getTransaction` can't report a rejection. CKB sends the transaction body only for pending, proposed or committed transactions (ckb `rpc/README.md`, `get_transaction`), and CCC 2.3.1 returns `undefined` without one (`transactionResponseTo`). The page now calls `get_transaction` directly, status only; checked from the isolated page in headless Chrome: `rejected`, with CKB's reason.
- **Clearing the stuck opening: done, 20:00 UTC.** After `submitSignedFundingTx`, `abandonChannel` can't cancel an opening. The docs' recovery is to spend one of the funding inputs in another wallet transaction. Felix's "Cancel this opening" transaction `0x43d2a2cc…fc8b` moved his two plain cells (17,933.96 CKB) back to his address for a 0.0002968 CKB fee and was committed in block 23,355,334; his 16 token cells were untouched. A few seconds later the maker marked the opening `Closed` / `FUNDING_ABORTED`: "Funding input spent by another committed transaction". Fiber v0.10.1 only aborts once a watched funding input is spent by a committed transaction (`tx_tracing_actor.rs`, source). A failed opening shows only with `list_channels` `only_pending`, not `include_closed` (RPC docs).
- **Found while reading the funding code: the retry would likely be rejected on fee.** Fiber sizes the fee for a standard 65-byte signature (`secp_sighash_placeholder_witness`, v0.10.1 `funding_tx.rs`), at a default 1,000 shannons/KB (`DEFAULT_FEE_RATE`, source). That is exactly CKB's minimum on both Testnet nodes (`tx_pool_info`), below which CKB rejects with -1104 (ckb `rpc/README.md`). Measured on the cancel transaction: JoyID's signature takes 347 bytes, 282 more than Fiber allows for, so a JoyID-signed funding transaction would fall below the minimum. CKB's minimum-fee check uses plain size, not the cycles-based weight (source: `tx-pool/src/util.rs`, `check_tx_fee`); the cancel transaction used 6,756,509 cycles.
- **Fee fix, two parts (Felix approved):** (1) the app asks Fiber for `funding_fee_rate` 3,000 shannons/KB, three times the minimum, which covers JoyID's extra 282 bytes for any funding transaction over 141 bytes and adds about 0.00002 CKB. (2) After JoyID signs, `checkFundingFee` works out the real fee against CKB's minimum for the transaction's size, counting 85 bytes for every witness the maker hasn't signed yet; if it's short, or anything else fails before submitting, the app calls `abandonChannel` (allowed until submission) and shows why. Checked in Node on the committed cancel transaction: it passes, and a copy paying Fiber's default 549 shannons is refused.
- **Second attempt, 20:13 UTC: failed before signing, nothing left Felix's wallet.** The maker had two openings from the browser 56 s apart: `0x84449473…` at 20:12:15, which it funded with its only plain cell (`0x7c5c2145…:2`, 99,653.99 CKB) and which then stalled at "collaboration completed"; and `0x095c601a…` at 20:13:11, which it couldn't fund ("capacity not enough: need more capacity, value=100.0") and aborted. The cell was live on chain and not spent in either Testnet node's pool, which leaves Fiber's in-memory hold as the only reason its picker skips a cell (`held_cells.rs`, source). The browser's 5-minute external-funding timeout didn't release it; the accepting maker waits up to `funding_timeout_seconds`, 1 day by default (config reference). Why the first opening stalled on the browser side is not known yet.
- **Unblocked, 20:36:51 UTC (Felix approved):** abandoned `0x84449473…` on the maker with `abandon_channel`; it now shows `Closed` / `FUNDING_ABORTED`. Whether the cell is free shows only at the next opening (the release is logged at debug level only).
- **Gaps this exposed:** the maker had a single plain cell, so one stuck opening blocked every trader (split since, D26); it auto-accepts any CKB channel and can hold its cell for a day, which anyone could use to lock its CKB; the app doesn't cancel a half-finished opening before starting another.
- **Stale wallet balance, fixed and seen working (Felix approved):** the page read the wallet's balance once, when it connected (`WalletStatus.tsx`, from W3), so after funding it still showed 17,933.9640198 CKB. It's now read again every 10 s, like the funding status, which also covers the cancel button and W5's transfer to the browser node's key. Felix's page then showed 17,733.96400138 CKB, matching the chain.
- **Maker's CKB split (follow-up, Felix approved and signed), 2026-12-11 21:12 UTC:** transaction `0x775c8952…9c9802`, committed in block 23,355,900, turned the maker's only plain cell (99,553.99997109 CKB) into ten 1,000 CKB cells and one of 89,553.99987109 CKB, fee 0.0001 CKB for 1,445 bytes (D26). Built unsigned with `ckb-cli tx` (ckb-cli 2.0.0's own help; the docs only show `wallet transfer`, one cell per transaction), signed and sent by Felix. A stuck opening now holds one cell, not all the maker's CKB; this shows only at the next opening.
- **Third attempt: done, 20:40:02 UTC.** Channel `0x83dec1eb…` is `ChannelReady` on the maker, 100 CKB spendable for Felix. Funding transaction `0x8593f487…61cc7`, committed in block 23,355,656: inputs Felix's JoyID cell (17,933.96 CKB) and the maker's freed cell `0x7c5c2145…:2`; outputs a 300 CKB channel cell, Felix's change 17,733.964 CKB and the maker's change. 1,179 bytes, fee 2,691 shannons (2,282 per KB). The fee equals 3,000 × 897 bytes: Fiber priced it with a standard signature, so its default rate would have paid 897 shannons, under CKB's 1,179 minimum. This proves both the fee problem and the fix. The abandon freed the maker's cell.

**P1-3 W5: the wallet tops up the browser node for the cWBTC reserve.** Done 2026-12-11 (D24).

- **What it does:** a "Your node's CKB" section shows the browser node's own CKB address (the lock `nodeInfo()` returns as `default_funding_lock_script`; fiber-js 0.10.1's types, not in the docs) and its balance, read every 10 s. Below 260 CKB, two clicks send the difference from the wallet: one builds the transfer (the docs' CCC pattern: `completeInputsByCapacity`, then `completeFeeBy`), one signs it in JoyID.
- **Why 260 CKB:** accepting a cWBTC channel takes a 185 CKB reserve from the accepting node's own key, more for a longer shutdown script (Transfer Stablecoins); ours is the JoyID lock, whose args are 22 bytes, 2 more than a standard lock's. The spent cell must also leave change of at least 61 CKB (capacity). About 70 CKB stays with the node after the channel opens; the reserve goes back to the wallet when it closes (S1).
- **Tidy-up in the same change:** the sign-and-send step the cancel button used is now shared (`wallet/send-prepared.ts`), and the error-text helper copied in four components is one file (`message-of.ts`).
- **Testnet, 21:46 UTC:** transaction `0xce69719d…40fc955`, committed in block 23,356,182, sent 260 CKB from Felix's JoyID wallet to a standard secp256k1 lock (args `0x1eb52851…2370`), which now holds 260 CKB. 896 bytes, fee 30,980 shannons: CCC sized the fee for JoyID's placeholder signature, so it's well above CKB's minimum.
- **Checks:** lint, typecheck, 92 tests and the build pass. Whether the node can pay its reserve from this shows in W6, when it accepts the cWBTC channel.

**P1-3 W6: the maker opens a capped cWBTC channel to the browser node.** Done 2026-12-11 (D24).

- **Flow:** the page's "Open your cWBTC channel" button asks the swap service (`POST /cwbtc-channels`, through the dev server's `/api` proxy). The service checks the maker's own records: the trader needs a ready CKB channel and no cWBTC channel yet. A cWBTC opening the trader never accepted (`NegotiatingFunding`) is abandoned and opened again. The maker then calls `open_channel` with 0.001 cWBTC, private, and the service returns the temporary channel ID. The browser node accepts it with 0 cWBTC and the JoyID wallet's lock as its shutdown script, retrying for up to 30 s while the maker's request reaches it.
- **Why 0.001 cWBTC per trader:** far more than a 100 CKB channel can buy, and it caps what any one trader takes from the maker's 50 cWBTC.
- **Testnet, 22:01 UTC:** channel `0xa797a45b…` is `ChannelReady`, maker 0.001 cWBTC / trader 0. Funding transaction `0xe6237918…8267d0e`, committed in block 23,356,308: the channel cell holds 370 CKB + 0.001 cWBTC, 185 CKB from each side. The browser node's 260 CKB cell went in and 74.99999754 CKB came back to it, so the node paid its 185 CKB reserve and a 0.00000246 CKB fee. The maker's side came from its 49 cWBTC cell and one of its 1,000 CKB cells (D26). No JoyID signature was needed.
- **Also:** the top-up section hides once the cWBTC channel exists, and the CKB and funding-status modules moved from `web/src/fiber/` to `web/src/channels/`.
- **Checked 2026-12-12:** the trader's 185 CKB goes back to the JoyID wallet when the channel closes. In Felix's full run, the cooperative close `0xc3f36d9f…` paid 184.99999223 CKB with 55 cWBTC units straight to the JoyID lock.
- **Not checked yet:** a pubkey that matches the format but isn't a real key gets a 500 from the service, not a 400.
- **Checks:** lint, typecheck, 98 tests and the build pass. The endpoint was also called through the proxy with a valid key that has no channels: refused with 409, nothing opened.

**P1-3: the quote and swap screens, and the maker pubkey check.** Done 2026-12-11.

- **What it does:** once both channels are ready, a swap section asks how much CKB to spend (1 to 100), gets a quote, and shows it with its rate and expiry. **Swap** runs the command-line trader's steps on the browser node through fiber-js (`web/src/trade/trade.ts`): an ordinary cWBTC invoice made with a random secret P (D3), start the swap, check the maker's CKB invoice with the shared `checkInvoice`, pay it with the D13 lock limits, then wait for the invoice to turn `Paid` and the payment `Success`. Each step is ticked on the page. No JoyID signature is needed.
- **Pubkey check:** the page refuses a quote that names a different maker pubkey than the one built into the app, on top of W2's peer check.
- **When it stops:** before the cWBTC arrives, the page cancels its own invoice, so the maker can't take the CKB, and says so. 6 tests with a stand-in node and service cover a quote from another maker, a swap started with another hash, a maker invoice for another amount, and a failed CKB payment: nothing is paid that shouldn't be, and the invoice is cancelled.
- **Testnet, 22:26 UTC, Felix's first browser swap:** quote `b71565b7…`: 9.72098532 CKB for 0.00000027 cWBTC. Payment hash `0x4699d7dd…8d3b`. The service reports `completed` 0.82 s after it started ("settled with the secret the trader revealed"). The maker's invoice is `Paid`, its cWBTC payment `Success` with no fee. Balances on the maker: CKB channel maker 9.72098532 / trader 90.27901468; cWBTC channel maker 0.00099973 / trader 0.00000027, no pending TLCs. So the maker paid cWBTC over the private channel, the step S1 skipped.
- **Found:** fiber-js 0.10.1's types name invoice attributes in PascalCase (`FinalHtlcMinimumExpiryDelta`), but the browser node returns them in snake_case like the RPC, which is what `checkInvoice` reads; the check passed on this swap.
- **Also:** the secret helpers moved from `swap/protocol/checks.ts` to `secret.ts`, because they use Node's crypto and the browser loads `checkInvoice`. The channel panels re-read every 10 s once ready, so balances follow swaps. To keep folders at 10 files or fewer, the channel panels moved to `web/src/channels/` and the swap panel to `web/src/trade/`; the trade's types are in `trade-types.ts`, keeping `trade.ts` under 150 lines.
- **Checks:** lint, typecheck, 104 tests and the build pass.

**P1-3: reconnecting after a dropped WebSocket (D21).** Done 2026-12-11.

- **What it does:** one watcher for the page (`web/src/fiber/maker-link.ts`, run by `use-maker-link.ts`) checks every 5 s whether the maker's pubkey is in the node's `listPeers`. If not, it dials again, waiting 1, 2, 4, 8, 16, then 30 s between failed tries, one dial at a time, and tries at once when the browser comes back online or the tab is shown again. The maker line updates live ("not connected (reason). Trying again at …, attempt n"), and the quote and swap buttons only work while the maker is connected. A swap in flight keeps its 60 s waits; if the link isn't back in time, the page cancels its own invoice as before, so P stays secret.
- **Why polling:** fiber-js has no connect or disconnect events (WASM Node). The config reference's `enable_peer_reconnect_backoff` (default on) reconnects peers with active channels, but the docs don't give its schedule or say the browser node runs it.
- **Drop test, 22:45:45 UTC (Felix approved):** the maker called `disconnect_peer` for Felix's node. It left the maker's peers within 3 ms and was back 5.9 s later, with both channels still `ChannelReady`. That fits the page's 5 s check plus a dial, but from the maker's side we can't tell whether the page or the node itself redialled.
- **Swap after the reconnect, 22:46:39 UTC:** 9.96313383 CKB for 0.00000028 cWBTC, `completed` 0.81 s after it started. Felix also ran three more swaps from the page at 22:29, 22:45:00 and 22:45:20, all `completed`. Over the five browser swaps the channels moved by exactly the quoted totals: CKB maker 49.29997102 / trader 50.70002898; cWBTC maker 0.00099862 / trader 0.00000138; no pending TLCs.
- **Checks:** lint, typecheck, 109 tests (5 new for the watcher) and the build pass.

**P1-3: the page in Felix's Trading App design (D27).** Built 2026-12-12; Felix checked it in Chrome in a full run from a clean node, 2026-12-12.

- **What changed:**
  - The page now has the design's two columns: the market on the left, the Buy card on the right, and stacked on a phone. It comes in light and dark, with Inter and Space Grotesk.
  - The Buy card quotes live as you type. Its 25/50/75/Max buttons are shares of the CKB you can spend in your channel, capped at the quote limit (100 CKB then; 10,000 CKB since 2026-12-14, D18).
  - Until setup is done, the setup steps take the Buy card's place.
  - "Your channels" replaces the design's exchange comparison, and "Your balances" its portfolio card.
  - The parts of the design with no real data behind them are left out; D27 lists them.
- **Service:** `GET /prices` and `GET /prices/history?range=…` (`swap/pricing/history.ts`).
  - Tried against Binance on 2026-12-12: 60, 96, 84, 90 and 365 points for 1h, 24h, 1w, 1m and 1y.
  - A bad range gets a 400.
  - The service was restarted with them.
- **Replaced from the 2026-12-12 morning layout:**
  - Atkinson Hyperlegible fonts, removed.
  - `SwapPanel`, now `BuyCard` with `use-live-quote` and `use-swap`.
  - `ChannelBars`, now `holdings/ChannelsTable`.
  - `NodeStatus` and `WalletStatus`: the header pill, `NodeFooter` and `use-wallet-account`.
  - `use-every`, now the shared `channels/use-channels.ts`.
- **Checked in the built-in browser:**
  - Desktop at 1440 px in light and dark, and a phone at 390 px.
  - The chart's hover and the 1w range.
  - That browser can't run the Fiber node, so its isolation check was turned off in the tab to see the layout.
- **Checked:** the Buy card, "Your channels" and "Your balances" with a real wallet and channels, in Felix's full run below.
- **Bug found in Felix's full run from a clean node, 2026-12-12, then fixed:** the "Sign with JoyID" button for the CKB channel disappeared.
  - The shared channel list (`use-channels.ts`) re-reads channels every 3 s while one is opening. It picked up the new channel while it waited for the signature, and `setup/CkbChannelPanel.tsx` showed the channel's "Opening" state before checking the signing step, so the button was replaced by "Opening (…) usually within about two minutes".
  - On Testnet: channel `0x792f3694…` with the maker reached `SigningCommitment` at 10:48:55 UTC; its funding transaction `0x3ca068f9…` was never signed, and CKB didn't know it. Nothing left the wallet.
  - The panel had checked the signing step first before the redesign, which is why the 2026-12-11 setup worked.
  - Fix: the panel now checks the busy and signing steps before the channel's state.
  - The docs give 5 minutes as the default external funding timeout (https://www.fiber.world/docs/build/sdk/wasm-node, External Funding), and our config doesn't change it. Yet the request wasn't dropped: after the fix, the same request was signed about 11:07 UTC, 18 minutes after it started, and the channel was ready at 11:08:02 (funding transaction `0x3ca068f9…`, block 23,362,192). Why the timeout didn't apply isn't known.
  - The page still tells the trader to sign "within 5 minutes, or the maker drops it", which this run didn't bear out.
  - Checks: lint, typecheck and the build pass. Tests: 1 failure in the first of 7 runs, not captured; the next 6 runs passed all 142. No test covers this panel.
- **The rest of that run, seen from the maker (node `02778b306444…`), 2026-12-12 UTC:**
  - cWBTC channel `0xd10fcb93…` ready at 11:11:04.
  - Buys: 26 units for 9.95946583 CKB at 11:11:10; 229 units for 89.64698374 CKB at 12:01:44. Both completed.
  - Sell: 200 units for 77.88064588 CKB at 13:36:04, completed.
  - Withdraw: both channels closed cooperatively at 13:37:53. Close transactions `0xc3f36d9f…` (cWBTC) and `0x2cb0db11…` (CKB) are both in block 23,363,339. The trader's outputs went straight to the JoyID lock: 55 cWBTC units with 184.99999223 CKB, and 178.27419101 CKB.
  - Felix confirmed the rest in Chrome: the sweep of the node's own CKB to the wallet, the wallet menu (Copy and Disconnect) and the page's look.
- **Checks:** lint, typecheck, 120 tests (4 new for the price history, 7 for the chart math) and the build pass. Every file is under 150 lines, and every folder holds 3 to 10 files.

**P1-3: selling cWBTC back for CKB (D28) and the wallet button (D29).** Built 2026-12-12. Felix's sell from Chrome worked, and he checked the wallet menu in his full run from a clean node the same day.

- **Selling:**
  - The swap service quotes and runs sells: `POST /quotes` with `side: "sell"` and `cwbtcAmount`.
  - The maker's hold invoice is then for cWBTC, and it pays the trader in CKB.
  - The quote is refused when the maker's side of the trader's CKB channel can't cover the sale, and says how much it holds.
- **Testnet, our command-line trader node:**
  - `npm run trade -- --sell 30` sold 30 cWBTC units for 10.62630912 CKB in 1.1 s (hash `0x5f5cd0f2…6215fe`).
  - On the maker's node: its token invoice is `Paid` and its CKB payout `Success`, with no fee. The channels moved exactly as quoted.
  - A 10 CKB buy afterwards also completed exactly.
  - Bad sell requests get a 400 with the reason.
  - The service was restarted on the new code and replayed its 811 logged swaps; none needed resuming.
- **The page:**
  - The trade card has Buy and Sell tabs.
  - Sell takes cWBTC with 25/50/75/Max of what you hold, and shows what the maker can pay.
  - The steps under the button name the right coins.
- **Wallet:**
  - The header has a "Connect wallet" button.
  - Once connected, the design's "● Connected ckt1…x8f2 ⌄" button opens a menu: full address, Copy, the wallet's CKB, Disconnect.
  - The maker's status has its own pill.
- **Code moves:**
  - The maker's steps moved to a new `swap/maker/` folder, with step 6 in `payout.ts`. `maker.ts` had grown past 150 lines, and `swap/protocol/` already held 10 files.
  - `swap/units/legs.ts` says which coin each leg moves.
  - `encodeScript` no longer uses Node's `Buffer`, which the browser lacks; it's needed on a sell.
- **Checked in the built-in browser:**
  - The Connect wallet button opens CCC's connector with JoyID only.
  - The header at 1440 px and 390 px.
  - The wallet menu's look and position under the button, from a copy of its markup with the real styles (that browser can't connect JoyID).
  - Escape closes the menu.
- **Testnet, the browser:** Felix's sell from Chrome, 00:03:57 UTC: 200 cWBTC units for 70.85718781 CKB, `completed` 0.81 s after it started (hash `0x44c2b688…f719f`). On the maker's node, its cWBTC invoice for 200 units is `Paid` and its CKB payout `Success`, with no fee. His channels moved by exactly the quoted amounts: cWBTC 192 + 27 (a buy at 00:01) − 200 = 19 units; the maker's CKB side 68.68322191 + 9.74693442 − 70.85718781 = 7.57296852 CKB; no pending TLCs.
- **Checked by Felix in Chrome, 2026-12-12:** the real wallet menu, including Copy and Disconnect.
- **Checks:** lint, typecheck, 129 tests (new: sell pricing, the channel cover check, old log lines as buys, two browser sells) and the build pass. Every file is under 150 lines, and every folder holds 3 to 10 files.

**P1-3: closing tests before building withdrawals (Felix approved 2026-12-12).** Run on Testnet with the native nodes, from scratchpad scripts (not in the repo). Each test opened a new 200 CKB channel from the trader node and a new 0.001 cWBTC channel from the maker. Both named Felix's JoyID lock as the trader's shutdown script, as the browser's channels do. Then 5 CKB went to the maker and 50 cWBTC units to the trader, pinned to the new channels with `build_router` + `send_payment_with_router`. The trader node's two older channels didn't move.

- **Test A, a cooperative close by the trader: passed.**
  - The trader called `shutdown_channel` with no `close_script`.
  - Both channels were `Closed` (`COOPERATIVE`) in about 84 s.
  - Both closing transactions were committed in block 23,357,733:
    | Channel | Closing tx | To Felix's JoyID lock | To the maker |
    |---|---|---|---|
    | CKB | `0xe5290b89…98f7c` | 194.9999947 CKB | 105 CKB |
    | cWBTC | `0x13051f51…1d337` | 50 cWBTC units + 184.99999223 CKB | 99,950 units + 185 CKB |
  - The amounts are exact.
    - CKB channel: the 200 CKB funding (with its 100 CKB reserve) less the 5 CKB paid, less the trader's fee of 0.0000053 CKB.
    - cWBTC channel: the 185 CKB reserve less a fee of 0.00000777 CKB.
  - So a JoyID lock saved at opening does receive a cooperative close. The RPC reference says `close_script` supports only the secp256k1 sighash-all lock, but that limit applies to the override, not to the saved script.
- **Test B, the maker force-closes while the trader is offline: the trader's share does not reach JoyID.**
  - The trader node was frozen with `kill -STOP`, then the maker called `shutdown_channel` with `force: true` at 03:37 UTC.
  - Each commitment transaction locked the whole channel in one commitment-lock cell, committed at 03:37:53 in epoch 14,355.
  - About one epoch later, at block 23,360,617, the maker settled **only its own share**. The trader's share stayed in a new commitment-lock cell: 194.99999543 CKB, and 184 CKB + 50 cWBTC units.
  - Resumed with `kill -CONT` at 07:55, the trader node's **watchtower** settled that share within 2 minutes (`0x9ea9926e…d731`, `0x37aa55a6…96e9`). It paid **the trader node's own key**, not the JoyID shutdown script, and paid the fees from that key's other cells.
  - So after a force close, the trader's funds need the trader's node, with its keys and channel data, and they land on the node's key. Losing the browser's data while a channel is open can lose the trader's share.
- **Not checked:** whether the browser's node (fiber-js) runs the same watchtower settlement. The docs recommend a native always-online `fnn` for watchtower work. The WASM source we read requires either a standalone watchtower URL or the built-in one, which is enabled by default. A force close started by the trader wasn't tested.
- **Problems on the way:**
  - Opening both of a test's channels at once failed. The trader key's cells were held by the first funding transaction ("capacity not enough", value 185), and Fiber dropped the second opening. Opening one at a time worked.
  - The public RPC `testnet.ckbapp.dev` stalled fundings for up to 22 minutes ("Actor handle took too long", `error sending request`). It also reset connections and refused Python's default User-Agent with a 403.

**P1-3: withdrawing to the wallet (D30, Felix approved 2026-12-12).** Built. Felix's first withdrawal from Chrome closed both channels and sent the node's own CKB to JoyID on Testnet 2026-12-12.
- **Built**, in `web/src/withdraw/`:
  - A Withdraw card under "Your balances", with a confirm step, that closes both channels cooperatively to the JoyID lock and follows each close until CKB commits it.
  - A "Your node's CKB" card, shown once no channel is open, that sends the browser node's own CKB and any cWBTC to the wallet, signed with the node's key.
  - The channel store now lists closing channels apart (`closing`), so a closing channel isn't shown as opening and can't trade.
- **Checks:**
  - lint, typecheck, 135 tests (6 new) and the build pass.
  - The sweep builder ran read-only against Testnet on the native trader node's lock: 3 inputs (plain CKB and cWBTC) became one cWBTC output to the JoyID lock and the rest as change to it, fee 0.0001136 CKB, amounts balanced. Nothing was signed or sent.
- **Felix's withdrawal from Chrome, 2026-12-12:** both channels went `ShuttingDown` at 08:25:29 UTC and `Closed` (`COOPERATIVE`) by 08:26:29, as seen from the maker. Both closing transactions were committed in block 23,360,949, with exact amounts:
  | Channel | Closing tx | To Felix's JoyID lock | To the maker |
  |---|---|---|---|
  | CKB | `0x92729f5d…ed945` | 162.72606287 CKB (Felix's 62.72606817 + the 100 CKB reserve, less a 0.0000053 CKB fee) | 137.27393183 CKB |
  | cWBTC | `0xe2c5e7fb…ba5a4` | 100 cWBTC units + 184.99999223 CKB (the 185 CKB reserve, less a 0.00000777 CKB fee) | 99,900 units + 185 CKB |
- **The node transfer, from Chrome:** `0xbb97a3c6…562e`, signed with the browser node's key, committed in block 23,360,976: one input, 74.99992614 CKB to Felix's JoyID lock as a plain cell. Felix's screenshot showed both channels "back in your wallet" with their explorer links, the "Done" note, and the node card's "Sent … waiting for CKB to confirm it".
- **Gap found, then fixed the same day (Felix: "Yes, build it"):** the page didn't show what a withdrawal returns in cWBTC. "Your balances" has no cWBTC-in-JoyID row, and its "CKB in JoyID" comes from CCC's `getBalance`, which counts only plain cells (no type script, no data; CCC 1.24.0 `getBalanceSingle`). So the cWBTC channel's 100 units and the 184.99999223 CKB that came back with them, in one xUDT cell, don't show anywhere on the page. Felix's JoyID lock now holds two such cWBTC cells (test A's and this one): 150 units in 369.99998446 CKB.
- **The fix:** "Your balances" now also shows "cWBTC in JoyID" and "CKB held with your cWBTC in JoyID", both in the dollar total. `holdings/wallet-cwbtc.ts` finds the wallet's cWBTC cells with the CCC signer's `findCells` (cWBTC's type script as the filter) and checks each cell's type exactly, because the filter matches by prefix (CCC 1.24.0's own filter does the same). It's read every 10 s with the CKB balance.
  - Checks: lint, typecheck, 138 tests (3 new) and the build pass. A read-only run against Felix's JoyID lock found 150 units (0.0000015 cWBTC) in 369.99998446 CKB, matching CKB's own cell list. Nothing signed or sent.
  - Felix's Chrome, 2026-12-12: the rows showed 0.0000015 cWBTC in JoyID ($0.07), 17,906.69 CKB in JoyID ($23.74) and 370 CKB held with the cWBTC ($0.49), total $24.31. That matches CKB's cell list. The rows add up to $24.30 because each is rounded on its own, while the total is rounded once from the exact values.
  - Found on the way, then fixed (Felix: "Yes, fix it"): the node transfer (`withdraw/sweep-node.ts`) collected token cells with the same prefix filter and no exact check, so a token whose type script merely starts with cWBTC's would have been swept in and its tokens lost. It now takes its token inputs from the same exact finder as "Your balances" (`cwbtcCells`). Checks: 139 tests (1 more) pass, and the read-only build on the native trader node's lock gave the same transaction as before.
  - Whether the browser node settles a force close by itself (test B).
- **Problem on the way:** CCC's default Testnet client hung in Node (no answer in 8 minutes). The dry run worked over `https://testnet.ckb.dev/`. The app runs in the browser and wasn't affected.

**P1-3: "Your balances" counts every CKB in the wallet (D31, Felix approved 2026-12-12).** Built and checked in Felix's Chrome 2026-12-12.
- A row "CKB held in your DOBs and other cells in JoyID", so the CKB rows add up to what JoyID shows.
- **Checks:** lint, typecheck, 142 tests (3 new) and the build pass. A read-only run against Felix's JoyID lock: 180,482.68965975 CKB in all = 17,906.68967529 plain + 369.99998446 with cWBTC + 162,206 in other cells. Nothing signed or sent.
- **Felix's Chrome, 2026-12-12:** 17,906.69 + 370 + 162,206 = 180,482.69 CKB, the same as JoyID's 180,482.6896. JoyID's DOBs tab lists four DOBs of 71,544, 17,082, 46,236 and 24,192 CKBytes (159,054 in all), inside the 162,206 row.
- **Still different from JoyID:** the dollar total, $238.49 against $84.04, only because the CKB price differs: Binance's $0.001321 against JoyID's implied $0.000466. Felix kept Binance's price (D31).

**P1-7: the maker deployed (D5, D21, D22, D33).** 2026-12-13 to 2026-12-14. Felix ran every server and dashboard step himself. The app is live at https://oppalix.felabs.dev.
- **The VM:** `oppalix-maker`, Google Cloud free trial, `europe-west1`, Debian 12, x86_64. Its first check passed: our Binance price URL answered HTTP 200 with both prices (2026-12-13).
- **The maker node:** `nervos/fiber:0.10.1` in Docker with host networking, config `nodes/server-maker/config.yml` (`store_sync_writes` on, O6). Pubkey `0347e2fd…494f3a`. After start, `node_info` answered and it had 2 peers.
  - **Problem on the way:** the first start set the RPC to `0.0.0.0:8227`, as Fiber's Docker page says, and the node restarted in a loop. v0.10.1 refuses a public RPC address without `rpc.biscuit_public_key`. Fixed with host networking and the RPC on `127.0.0.1` (D5).
- **Funding:** 20,000 CKB from the Mac maker in one transaction, as 10 cells of 1,000 CKB and one of 10,000 (D26): `0xdce1052c…1413e`, block 23,378,752. 100 cWBTC from the cWBTC faucet: `0xc249922c…e759`. The Mac maker kept 79,955 CKB.
- **The tunnel:** `oppalix`, with `cloudflared` 2026.12.0 as a system service. `oppalix-fiber.felabs.dev` → port 8228 and `oppalix-api.felabs.dev` → port 8300 (D21). A WebSocket request through it got HTTP 101 and then the node's own handshake. The names were first `fiber.` and `api.felabs.dev`; Felix had them renamed, since felabs.dev is a company domain.
- **The swap service:** `node:24.10.0-slim` in Docker with host networking, running a git clone of this repository, with `ALLOWED_ORIGIN=https://oppalix.felabs.dev`. Through the tunnel it answered with the CORS headers for the site only (D33).
- **The site:** Cloudflare Pages project `oppalix`, built from `main` (D33). Felix's first try made a Worker that served the source folder, so the page was blank; the Pages project works and the Worker was deleted. Pages also lost its GitHub connection once, which Felix fixed.
- **Felix's full run in Chrome on https://oppalix.felabs.dev, 2026-12-14:** "it works". He then hit the 100 CKB swap limit (HTTP 400 on `POST /quotes`).
- **The limit raised to 10,000 CKB** (D18, Felix: "10,000 CKB"), commit `28108b0`, live after Felix pulled and restarted the swap service. Checked against the live API: a 200 CKB buy and a 400-unit sell pass the size check (my test pubkey has no channels, so they got 409), and 10,000 CKB plus one shannon gets 400. The live site serves the new build.
- **Measured from the VM (D22), 2026-12-14:**
  - **Swap time:** about 2.1 s through the tunnel, against 0.8 to 1.1 s on the Mac. Five swaps in the service's log took 2.10, 2.12, 2.11, 2.11 and 2.63 s.
  - **Data use:** about 30 MB an hour (0.7 GB a day), two-thirds outgoing, from the VM's network counter. A window with one swap, 9 minutes of an open trading page and about 17 quotes ran at the same rate as a window with nothing in the log, so a swap's own traffic is too small to see. The trial credit pays for it.

**After P1-7: the swap modal and a profile page (D34).** 2026-12-14, from Felix's run on the live site.
- **The swap modal:** Buy or Sell now opens a modal with the swap's steps, then "You got … for …" or why it stopped. Commit `d985141`, live on https://oppalix.felabs.dev the same day.
- **The profile page:** your balances and withdrawing moved off the trading page onto a profile page, opened from the wallet menu's "Your profile" button (commit a105ed3). Redesigned the same day at Felix's request: your address with Copy and your total on top, then "In your channels" with Withdraw under it (greyed out, with the reason, when there's nothing to withdraw) and "In your JoyID wallet", side by side on a laptop.
- **Checked** on temporary test pages in the in-app browser, which no longer runs the full app. Still to check in Felix's Chrome: a real swap in the modal, that Esc after a swap resets the trade card, and the profile page with real channels, a withdrawal and the Copy button.

**The page on a phone (D35).** 2026-12-14, at Felix's request: every part of the page checked at 375 px and 360 px with sample data. Fixed:
- the wallet menu running off the screen;
- "Your channels" hiding two columns off to the right;
- the trade card cutting off small cWBTC amounts (on a laptop too);
- the chart's times wrapping;
- the "Buy or sell" button showing during a withdrawal;
- the profile page's Copy button wrapping onto its own line;
- the floating "Buy or sell" button covering the bottom of the trade card: it now hides while the card is on screen (Felix's choice).

Left to Felix: the maker's status showing as a bare dot on a phone. Not checked on a real phone.

**The server maker's funding timeout (D36, P1-3 W4 follow-up).** 2026-12-14. `nodes/server-maker/config.yml` now drops a channel opening a trader never finished after 30 minutes instead of Fiber's default day, so unfinished openings can't hold the maker's ten 1,000 CKB cells and block new traders. fnn v0.10.1 knows the setting, and the file parses with it.
- **Live 2026-12-14 (commit `9856491`), Felix ran each step:** the maker container reads `~/fiber-node/config.yml` (mounted at `/fiber`, `FIBER_HOME=/fiber`, no `FIBER_CONFIG`), not the git clone. Felix pulled the clone, checked that the live file differed from the repo's only by the 5 new lines, kept the old one as `~/fiber-node/config.yml.bak-2026-12-14`, copied the new one in and restarted `fiber-maker`.
- **After the restart:** running, no error lines in the log, version 0.10.1, 6 peers. `channel_count` was 0, because the maker had no open channels: `list_channels` with closed ones lists 4, all `Closed`, from Felix's earlier runs and withdrawals.
- **Not seen yet:** the timeout itself. It shows only when an opening is left unfinished for 30 minutes; the maker's log should then say "Abort funding on timeout" (`channel.rs`, info level).

**A loading animation on every wait.** 2026-12-16, Felix's suggestion: each waiting line now has a turning spinner in front (`web/src/ui/Waiting.tsx`, styles in `ui.module.css`, from Modern Web Guidance's spinner guide). That covers the setup steps (checking channels, agreeing and opening each channel, signing in JoyID, the top-up and the cancel), "Swapping…" on the swap button, the step a swap is on in the swap modal, the withdraw steps, starting the Fiber node, loading the chart and reading balances on the profile page. With reduced motion it turns slowly instead of stopping. Checked on a temporary test page in the in-app browser, which can't run the full app; not yet seen in Chrome on the real waits.

**Deposit matching test (TASKS P2-6, a research question).** 2026-12-16, on the Mac's own nodes, at Felix's request. Nothing reached the chain.
- The trader node asked for a 150 CKB channel with external funding (`open_channel_with_external_funding`, its own lock as the funding lock). That leaves it 50 CKB to spend, under the maker's 100 CKB `open_channel_auto_accept_min_ckb_funding_amount`, so the maker didn't auto-accept it.
- The maker saw the waiting request in `list_channels` with `only_pending`: `NegotiatingFunding`, no flags, `is_acceptor: true`, the trader's 50 CKB as `remote_balance`. Its `channel_id` worked as `accept_channel`'s `temporary_channel_id`. The RPC docs don't say how the accepting side finds a request.
- `accept_channel` with `funding_amount` 150 CKB returned the final channel ID, and a few seconds later the trader got its unsigned funding transaction: in, 98,055 CKB from the trader and 900 + 105 CKB from the maker; out, 300 CKB into the channel plus each side's change. Both sides then showed 50 CKB to spend, since each keeps a 100 CKB reserve. So matching means the maker puts in the same total as the trader.
- Cleanup: `abandon_channel` on both nodes before anyone signed (both show "Channel was abandoned", `FUNDING_ABORTED`), and the test link between the two nodes was disconnected.
- A build would need (not started): `auto_accept_channel_ckb_funding_amount: 0` on the server maker (config reference: "Set to `0` to disable auto-accept"), a watcher in the swap service that accepts each waiting request with a matching amount under caps, and more CKB for the server maker. Felix made paying out in full a research question, with no code changes before the deadline (TASKS P2-6).

**A tester's failed CKB channel openings, and two page fixes.** 2026-12-16. A tester sent Felix three screenshots (Telegram, 17:16 to 17:34 Kenya time, 14:16 to 14:34 UTC): Fiber's raw "capacity not enough … value=200.00001377", "Agreeing the channel with the maker…" that seemed to take forever, and "Channel not found". The server maker's `list_channels` with `only_pending` (Felix ran it, read-only) showed three openings from trader node `023e7990e8`, all 200 CKB, all `FUNDING_ABORTED` with "External funding transaction submission timed out", none with a funding transaction, so no funds moved:
- 13:53:07 and 14:05:25 UTC stopped in `NegotiatingFunding` with both sides' init sent: the settings were agreed, but the trader's node never built the funding transaction, because the tester's JoyID wallet didn't have 200 CKB plus the fee free (the first screenshot). The page showed the error at once; the maker waited out the 5 minutes. This morning's tester (`02f6db99de`) had six openings stop at the same point, which fits the same cause, unconfirmed.
- 14:20:42 UTC, channel `0xc1ccdc55…`, stopped in `SigningCommitment` with both commitment signatures sent: the maker agreed and the transaction was ready for JoyID, but it wasn't signed and submitted within Fiber's 5 minutes (`external_funding_timeout_seconds`, default 300 s), and the page's later call got "Channel not found". How the 5 minutes were split between agreeing, the Sign button and JoyID is unknown.
- The live maker had 13 free plain cells, 19,127.79 CKB (public Testnet RPC, 14:39 UTC), so its own funds weren't the problem.
- **Fixes (Felix: "Yes, build both"):** step 2 now checks the wallet's free CKB (CCC's `getBalance`, plain cells) before asking the maker, and says how much it has and needs, pointing to the faucet (`checkWalletCovers`, channels/ckb-channel.ts). Fiber's two common opening errors now show in plain words, and other Fiber errors without their `ErrorObject` wrapper (channels/opening-errors.ts). Unit tests cover both, with the tester's exact error texts. Not yet seen in Chrome.

**A landing page, with the app moved to /app/ (D38).** 2026-12-18, at Felix's request. Built and checked locally, and Felix checked the app at `/app/` in his Chrome. Not deployed yet.
- **Checked in the in-app browser** against the Mac's maker and swap service: desktop at 1440 and 1280 px and a phone at 375 px, in light and dark. The live price and the 24h chart load, the replay plays once it's on screen and again on "Play it again", and nothing runs off the side on the phone. "Open the app" goes to `/app/`, which loads the app (that browser then shows the "use Chrome" notice, as before).
- **Checks:** lint, typecheck, 157 tests and the build pass. The build has `dist/index.html` and `dist/app/index.html`; the landing page loads 8.9 kB of its own JavaScript and a 231 kB chunk shared with the app (73 kB gzipped), not the app's 17.6 MB.
- **Felix's Chrome, 2026-12-18:** the app at `/app/` works against the local maker.
- **Still to check after deploying:** that the live `/app/` shows the same channels and balances as before.
- The local packages were reinstalled the same day: both `node_modules` folders and npm's cache had been deleted outside this work.

## Broken

- Why the browser's first opening at 20:12:15 (`0x84449473…`) stalled is only partly known. Its records (checked 2026-12-12): the browser's says "Funding transaction aborted", the maker's "Channel was abandoned" (our abandon at 20:36:51). So our app's abandon after a failed signature (it would read "Channel was abandoned" on the browser) and the 5-minute signing timeout ("External funding transaction submission timed out") are ruled out. In v0.10.1 a bare funding abort on the opening side comes only from the reconnect handler: when the two nodes reconnect while an opening is still being agreed, Fiber aborts it instead of resuming (`channel.rs`, `handle_reestablish_channel_message`, source). So the browser's link to the maker dropped and came back during that opening, most likely a page reload. The maker never closed its side, and why it didn't get or act on the browser's abort is unknown: both nodes' logs of it are gone. The normal order to compare a future stall against: "Trying to open a channel with external funding", the browser node's CKB lookups, JoyID signing, `submitSignedFundingTx`, then "is now ready".

## Known gaps and risks, from the docs review

| Item | What the docs say | How we handle it |
|---|---|---|
| Throughput | No trades-per-second figure anywhere | Measured on one Mac with one channel pair (P0-7): one swap takes about 0.8 to 1.1 s end to end; 125 started at once completed at 32.3 swaps/s, median 2.3 s. At most about 90 payments can be in flight per channel, set by Fiber's pathfinding, not the 125 TLC limit |
| "No wrapped assets" | The Cross-Chain Hub swaps "wrapped BTC on CKB" for native BTC on Lightning | Don't claim it; research other paths |
| Payjoin privacy | Not mentioned in the Fiber or Nervos docs | Research item |
| Free-option risk | The final-hop TLC expiry is at least about 160 minutes, and Fiber adds at least 4 h of privacy padding (source, not docs). The trader's 1 h invoice expiry doesn't stop a late settle (P0-4 probe). So a trader can delay settling by about 4 h with an honest node, and up to 6 h 40 min with a modified one | Short quote windows, spreads and per-trader limits (D4, D13) |
| Offline trader mid-swap | Not in the docs. In v0.10.1's source, a payer force-closes the channel if the receiver hasn't released a held payment 160 min before its lock ends | A browser trader who closes the tab after the maker paid makes the maker force-close that trader's cWBTC channel about 4 h later. The browser's ordinary invoice (D3) settles the moment the cWBTC arrives, so the risky gap is from paying the CKB until the cWBTC arrives, 0.5 s in the P1-2 test. Still needs handling in the trader app (P1-3) |
| Swap service limits (D18) | Not covered | Known debt: polling load per swap, no liquidity reserved per quote, no auth or rate limit (now public through the tunnel since P1-7; CORS allows only our site, D33), the log only grows, one service process per node |
| Paying out a trader's profit | Not covered | The maker pays only from its side of that trader's own channels. Its side of the CKB channel holds just what the trader paid in (its 100 CKB auto-accept contribution is its reserve), so after BTC rises more than about 2% a trader can't sell all their cWBTC back at once. The quote is refused before anything moves, and the rest stays as cWBTC. How to pay out in full is a research question (TASKS P2-6) |
| Price source | Not covered by the Fiber or Nervos docs | Binance's public market data (D17). If a fetch fails or the price is too old, the service stops quoting instead of guessing |
| Cross-Chain Hub | Described as in the "prototype verification stage" | Later phase, Testnet only |
| Browser access to the maker | Correction: the docs do cover this. Fiber's WSS guide, linked from Run a Node as "WSS Configuration", puts nginx with a certificate in front of the node. We missed it earlier | Our own `/wss/` endpoint through a Cloudflare tunnel on Felix's domain (D21), with the guide's nginx setup as the fallback. The tunnel isn't covered by the Fiber docs, so it had to pass a browser-node test. Passed 2026-12-14: Felix's full run on https://oppalix.felabs.dev went through it |
| Hosting the maker | Not covered | Google Cloud free-trial VM in Europe, at $1 or less (D22), deployed in P1-7. Binance answers from the VM. A swap takes about 2.1 s through the tunnel, and the VM uses about 30 MB an hour whether or not anyone trades |
| Fiber in Docker | The Docker page says to set the RPC to `0.0.0.0:8227`, and doesn't say that v0.10.1 then refuses to start without `rpc.biscuit_public_key` (the config reference and the source do) | Docker with host networking, so the RPC stays on `127.0.0.1` (D5) |
| Hold invoices in fiber-js | The JS SDK page describes `settleInvoice`, but the fiber-js API tables don't list it, and the docs warn the SDK's invoice type may require a preimage | Checked in P1-2: the typed API can't do hold invoices. The browser trader uses an ordinary invoice instead (D3), verified on Testnet. An answer I received on 2026-12-14 confirms `settle_invoice` works through `invokeCommand` |

## Next

P0, P1-1 and P1-2 are done. P1-3, the trader web app, works end to end: connect JoyID, open both channels, buy, sell back and withdraw. It's done (2026-12-14). Of its W4 follow-ups, the server maker's funding timeout is 30 minutes, live since 2026-12-14 (D36). Felix skipped the other two: a cancel button for an opening left unsigned after a reload, and finding why one opening stalled in the browser. Both stay as known gaps.

P1-7 is done: the app went live at https://oppalix.felabs.dev on 2026-12-14, and the VM's swap time and data use are measured (D22).

Left for later by Felix (2026-12-14), as it isn't on the checklist: auth and rate limits on the now-public API (D18, D33). Also not started: backups of the server maker's node data.

P1-5, real users, runs in the background: the tester invite is drafted for Felix to post on Nervos Talk, and Felix is inviting a Fiber DevRel on Telegram. Work doesn't wait for testers (Felix, 2026-12-15). P2-1, the Lightning leg, was checked on 2026-12-15 and is roadmap only (D37): Testnet has no public Cross-Chain Hub, so it would mean running our own Lightning node. P2-5, agentic trading, was added on 2026-12-16 as roadmap only, for quest field 14. Next: the research items P2-2 to P2-4, then P1-6, quest fields 10 and 14, by 2026-12-17. See [TASKS.md](TASKS.md).

## Hackathon

- The "Share your project details" quest is due **2026-12-19**. Aim to submit by 2026-12-17.
- Two fields wait for real results: **10. Validation and traction** and **14. Technical implementation and roadmap**.
