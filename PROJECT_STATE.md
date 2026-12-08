# Project state

**Last updated:** 2026-12-09

## Implemented

Nothing yet. The repository contains only planning documents.

## Broken

Nothing, because there's no code yet.

## Known gaps and risks, from the docs review

| Item | What the docs say | How we handle it |
|---|---|---|
| Throughput | No trades-per-second figure anywhere | Measure on Testnet and publish our own numbers |
| "No wrapped assets" | The Cross-Chain Hub swaps "wrapped BTC on CKB" for native BTC on Lightning | Don't claim it; research other paths |
| Payjoin privacy | Not mentioned in the Fiber or Nervos docs | Research item |
| Free-option risk | The final-hop TLC expiry is at least about 160 minutes, so a trader can delay settling | Short quote windows, spreads and per-trader limits |
| Cross-Chain Hub | Described as in the "prototype verification stage" | Later phase, Testnet only |
| Browser access to the maker | The docs don't explain how to give our own node a `/wss/` address | Open question; see [ARCHITECTURE.md](ARCHITECTURE.md) |
| Hold invoices in fiber-js | `settleInvoice` exists, but the docs warn about the SDK's pinned invoice type | Verify in fiber-js v0.10.1 |
| Email sign-in (proposed) | Not covered; the docs only cover passkey- and password-backed credentials (fiber-pay) | Research a way that keeps users in control of their keys |

## Next

Start with task **P0-1** in [TASKS.md](TASKS.md): set up two Testnet Fiber nodes.

## Hackathon

- The "Share your project details" quest is due **2026-12-19**. Aim to submit by 2026-12-17.
- Two fields wait for real results: **10. Validation and traction** and **14. Technical implementation and roadmap**.
