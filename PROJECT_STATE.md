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

No swap code yet.

## Broken

Nothing known.

## Known gaps and risks, from the docs review

| Item | What the docs say | How we handle it |
|---|---|---|
| Throughput | No trades-per-second figure anywhere | Measure on Testnet and publish our own numbers |
| "No wrapped assets" | The Cross-Chain Hub swaps "wrapped BTC on CKB" for native BTC on Lightning | Don't claim it; research other paths |
| Payjoin privacy | Not mentioned in the Fiber or Nervos docs | Research item |
| Free-option risk | The final-hop TLC expiry is at least about 160 minutes, so a trader can delay settling | Short quote windows, spreads and per-trader limits |
| Cross-Chain Hub | Described as in the "prototype verification stage" | Later phase, Testnet only |
| Browser access to the maker | The docs don't explain how to give our own node a `/wss/` address | Our `fnn` already listens for `/ws/` on port 8228; `/wss/` still needs TLS in front. Open question; see [ARCHITECTURE.md](ARCHITECTURE.md) |
| Hold invoices in fiber-js | `settleInvoice` exists, but the docs warn about the SDK's pinned invoice type | Verify in fiber-js v0.10.1 |
| Email sign-in (proposed) | Not covered; the docs only cover passkey- and password-backed credentials (fiber-pay) | Research a way that keeps users in control of their keys |

## Next

Task **P0-2** in [TASKS.md](TASKS.md): open a CKB channel (trader → maker) and a cWBTC channel (maker → trader), and confirm both reach Ready.

## Hackathon

- The "Share your project details" quest is due **2026-12-19**. Aim to submit by 2026-12-17.
- Two fields wait for real results: **10. Validation and traction** and **14. Technical implementation and roadmap**.
