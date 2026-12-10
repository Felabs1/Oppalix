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

**P0-3: the swap protocol, success path.** Verified 2026-12-10 with `npm run swap` ([swap/run-swap.ts](swap/run-swap.ts)):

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

**P0-4: the swap's failure paths.** In progress; scenarios A, B and D verified 2026-12-10:

| Test | Result |
|---|---|
| Probe: hold invoice with a 2 min expiry, paid, then left | 90 s after expiry: still `Received`, payment still held, and `settle_invoice` was **accepted**. The docs' Hold Invoice page says the hold ends at the invoice's expiry; v0.10.1 doesn't do that once the payment has arrived (source: `network.rs`) |
| Success run with the new locks (D13) | 1.09 s. Trader's lock 1,020.0 min, maker's deadline 840.0 min, cap 419 min, maker's lock 400.0 min |
| A: maker stops after the trader settled | `recover` checked `sha256(P) == H` and settled in 0.25 s |
| B: maker stops after the trader paid | `recover` cancelled; trader's payment `Failed (InvoiceCancelled)` at once, CKB back |
| Maker stops before the trader paid | `recover` cancelled the `Open` invoice |
| C: trader never settles after the maker paid | Running since 20:22 UTC. Expected: the trader's node gives the cWBTC back at about 00:21 UTC (lock 03:02 UTC − 161 min), then `recover --watch` cancels |

- After a payment fails back, both nodes can still list its TLC as `RemoveAckConfirmed` for a while. The docs say that state is safe to remove, so `recover` and `status` ignore it.
- The trader's own invoice stays `Open` until its 1 h expiry after a failed swap. Harmless, but the trader app should cancel it (P0-6).
- The success, A, B and step-4 runs were repeated after each code refactor (D15) with identical results.
- Channels now: CKB trader 810 / maker 90; cWBTC trader 1 / maker 49, which still includes scenario C's held 0.1 cWBTC on the maker's side.
- Checks: `npm run typecheck`, `npm run lint` and `npm test` (41 of 41) are clean.

**P0-5 (2026-12-11):** swap state will be kept in an append-only log file (D16), and prices come from Binance's public market data (D17). Both are built in P0-6. Until then, the swap script keeps the secret `P` in memory only. `recover` covers a maker crash because the maker's node keeps everything it needs, including `P` once its payment succeeds.

## Broken

Nothing known.

## Known gaps and risks, from the docs review

| Item | What the docs say | How we handle it |
|---|---|---|
| Throughput | No trades-per-second figure anywhere | First measurement: one swap takes about 1.1 s end to end (two local nodes, direct channels, one swap at a time). Concurrent swaps not measured yet |
| "No wrapped assets" | The Cross-Chain Hub swaps "wrapped BTC on CKB" for native BTC on Lightning | Don't claim it; research other paths |
| Payjoin privacy | Not mentioned in the Fiber or Nervos docs | Research item |
| Free-option risk | The final-hop TLC expiry is at least about 160 minutes, and Fiber adds at least 4 h of privacy padding (source, not docs). The trader's 1 h invoice expiry doesn't stop a late settle (P0-4 probe). So a trader can delay settling by about 4 h with an honest node, and up to 6 h 40 min with a modified one | Short quote windows, spreads and per-trader limits (D4, D13) |
| Offline trader mid-swap | Not in the docs. In v0.10.1's source, a payer force-closes the channel if the receiver hasn't released a held payment 160 min before its lock ends | A browser trader who closes the tab after the maker paid makes the maker force-close that trader's cWBTC channel about 4 h later. Needs handling in the trader app (P0-6) |
| Price source | Not covered by the Fiber or Nervos docs | Binance's public market data (D17). If a fetch fails or the price is too old, the service stops quoting instead of guessing |
| Cross-Chain Hub | Described as in the "prototype verification stage" | Later phase, Testnet only |
| Browser access to the maker | The docs don't explain how to give our own node a `/wss/` address | Our `fnn` already listens for `/ws/` on port 8228; `/wss/` still needs TLS in front. Open question; see [ARCHITECTURE.md](ARCHITECTURE.md) |
| Hold invoices in fiber-js | `settleInvoice` exists, but the docs warn about the SDK's pinned invoice type | Verify in fiber-js v0.10.1 |
| Email sign-in (proposed) | Not covered; the docs only cover passkey- and password-backed credentials (fiber-pay) | Research a way that keeps users in control of their keys |

## Next

Finish **P0-4** in [TASKS.md](TASKS.md) when scenario C ends, then **P0-6**: the swap service (quote engine, state machine, the log file from D16, and the HTTP API).

## Hackathon

- The "Share your project details" quest is due **2026-12-19**. Aim to submit by 2026-12-17.
- Two fields wait for real results: **10. Validation and traction** and **14. Technical implementation and roadmap**.
