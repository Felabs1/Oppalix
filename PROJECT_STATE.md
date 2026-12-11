# Project state

**Last updated:** 2026-12-11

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
- Files: [scripts/install-fnn.sh](scripts/install-fnn.sh), [scripts/start-node.sh](scripts/start-node.sh), [nodes/maker/config.yml](nodes/maker/config.yml), [nodes/trader/config.yml](nodes/trader/config.yml), [.gitignore](.gitignore).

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

**P0-3: the swap protocol, success path.** Verified 2026-12-10 with `npm run swap` ([swap/cli/run-swap.ts](swap/cli/run-swap.ts)):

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

## Broken

Nothing known.

## Known gaps and risks, from the docs review

| Item | What the docs say | How we handle it |
|---|---|---|
| Throughput | No trades-per-second figure anywhere | Measured on one Mac with one channel pair (P0-7): one swap takes about 0.8 to 1.1 s end to end; 125 started at once completed at 32.3 swaps/s, median 2.3 s. At most about 90 payments can be in flight per channel, set by Fiber's pathfinding, not the 125 TLC limit |
| "No wrapped assets" | The Cross-Chain Hub swaps "wrapped BTC on CKB" for native BTC on Lightning | Don't claim it; research other paths |
| Payjoin privacy | Not mentioned in the Fiber or Nervos docs | Research item |
| Free-option risk | The final-hop TLC expiry is at least about 160 minutes, and Fiber adds at least 4 h of privacy padding (source, not docs). The trader's 1 h invoice expiry doesn't stop a late settle (P0-4 probe). So a trader can delay settling by about 4 h with an honest node, and up to 6 h 40 min with a modified one | Short quote windows, spreads and per-trader limits (D4, D13) |
| Offline trader mid-swap | Not in the docs. In v0.10.1's source, a payer force-closes the channel if the receiver hasn't released a held payment 160 min before its lock ends | A browser trader who closes the tab after the maker paid makes the maker force-close that trader's cWBTC channel about 4 h later. The browser's ordinary invoice (D3) settles the moment the cWBTC arrives, so the risky gap is from paying the CKB until the cWBTC arrives, 0.5 s in the P1-2 test. Still needs handling in the trader app (P1-3) |
| Swap service limits (D18) | Not covered | Known debt: polling load per swap, no liquidity reserved per quote, no auth or rate limit (localhost only), the log only grows, one service process per node |
| Price source | Not covered by the Fiber or Nervos docs | Binance's public market data (D17). If a fetch fails or the price is too old, the service stops quoting instead of guessing |
| Cross-Chain Hub | Described as in the "prototype verification stage" | Later phase, Testnet only |
| Browser access to the maker | Correction: the docs do cover this. Fiber's WSS guide, linked from Run a Node as "WSS Configuration", puts nginx with a certificate in front of the node. We missed it earlier | Our own `/wss/` endpoint through a Cloudflare tunnel on Felix's domain (D21), with the guide's nginx setup as the fallback. The tunnel isn't covered by the Fiber docs, so it must pass a browser-node test in P1-3 |
| Hosting the maker | Not covered | Google Cloud free-trial VM in Europe, at $1 or less (D22). Before we rely on it: check our Binance price URL from the VM, swap time and data use (P1-7) |
| Hold invoices in fiber-js | The JS SDK page describes `settleInvoice`, but the fiber-js API tables don't list it, and the docs warn the SDK's invoice type may require a preimage | Checked in P1-2: the typed API can't do hold invoices. The browser trader uses an ordinary invoice instead (D3), verified on Testnet |
| Email sign-in (proposed) | Not covered; the docs only cover passkey- and password-backed credentials (fiber-pay) | Research a way that keeps users in control of their keys |

## Next

P0 is done. P1-1 is done (2026-12-11): the web app uses Vite + React + TypeScript (D20); browser traders reach the maker through our own `/wss/` endpoint behind a Cloudflare tunnel (D21); and the maker will be hosted on a Google Cloud free-trial VM in Europe (D22). Felix enabled the trial the same day. No VM exists yet.

P1-2 is done (2026-12-11): the browser trader uses an ordinary invoice, and only the maker keeps a hold invoice (D3).

Next: **P1-3**, the trader web app. See [TASKS.md](TASKS.md).

## Hackathon

- The "Share your project details" quest is due **2026-12-19**. Aim to submit by 2026-12-17.
- Two fields wait for real results: **10. Validation and traction** and **14. Technical implementation and roadmap**.
