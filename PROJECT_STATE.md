# Project state

**Last updated:** 2026-12-10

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

Not yet: failure paths (P0-4), saving swap state across a crash (O3), and a price source (O4). The script keeps the secret `P` in memory only. If it crashes before step 7, nobody can settle, and both payments return when their locks end (at most 16 h for the trader's CKB).

## Broken

Nothing known.

## Known gaps and risks, from the docs review

| Item | What the docs say | How we handle it |
|---|---|---|
| Throughput | No trades-per-second figure anywhere | First measurement: one swap takes about 1.1 s end to end (two local nodes, direct channels, one swap at a time). Concurrent swaps not measured yet |
| "No wrapped assets" | The Cross-Chain Hub swaps "wrapped BTC on CKB" for native BTC on Lightning | Don't claim it; research other paths |
| Payjoin privacy | Not mentioned in the Fiber or Nervos docs | Research item |
| Free-option risk | The final-hop TLC expiry is at least about 160 minutes, and Fiber adds at least 4 h of privacy padding (source, not docs). So a trader can delay settling by up to 6 h 40 min with our settings | Short quote windows, spreads and per-trader limits (D4, D13) |
| Cross-Chain Hub | Described as in the "prototype verification stage" | Later phase, Testnet only |
| Browser access to the maker | The docs don't explain how to give our own node a `/wss/` address | Our `fnn` already listens for `/ws/` on port 8228; `/wss/` still needs TLS in front. Open question; see [ARCHITECTURE.md](ARCHITECTURE.md) |
| Hold invoices in fiber-js | `settleInvoice` exists, but the docs warn about the SDK's pinned invoice type | Verify in fiber-js v0.10.1 |
| Email sign-in (proposed) | Not covered; the docs only cover passkey- and password-backed credentials (fiber-pay) | Research a way that keeps users in control of their keys |

## Next

Task **P0-4** in [TASKS.md](TASKS.md): the swap's failure paths. Confirm all funds come back when either side stops.

## Hackathon

- The "Share your project details" quest is due **2026-12-19**. Aim to submit by 2026-12-17.
- Two fields wait for real results: **10. Validation and traction** and **14. Technical implementation and roadmap**.
