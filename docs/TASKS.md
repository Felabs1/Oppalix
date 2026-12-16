# Tasks

In priority order. **P0** is needed for a working hackathon demo, **P1** completes the product for the submission, and **P2** comes after.

## P0: core swap on Testnet

- [x] **P0-1. Two Testnet Fiber nodes.** Run `fnn` v0.10.1 for a maker and a trader. Fund each with at least 500 Testnet CKB, and fund the maker with cWBTC. Add cWBTC to `ckb.udt_whitelist` on both nodes.
  Docs: [Transfer Stablecoins](https://www.fiber.world/docs/quick-start/transfer-stablecoin), [Docker](https://www.fiber.world/docs/quick-start/run-a-node/docker)
  Done 2026-12-10. Both nodes run natively (decision D5); see README, "How to run".
- [x] **P0-2. Open the channels.** A CKB channel funded by the trader (trader → maker) and a cWBTC channel funded by the maker (maker → trader). Confirm both reach Ready.
  Done 2026-12-10: 1,000 CKB and 50 cWBTC, both `ChannelReady`. See README step 6 and PROJECT_STATE.
- [x] **P0-3. Swap script, success path.** Run the six-step swap from [ARCHITECTURE.md](ARCHITECTURE.md) using two hold invoices with the same payment hash. Confirm both invoices end `Paid` and the channel balances moved correctly.
  Docs: [Hold Invoice](https://www.fiber.world/docs/concept/payments/hold-invoice)
  Done 2026-12-10: `npm run swap` completes in about 1.1 s with capped locks (16 h / 6 h 40 min; 17 h / 6 h 40 min since P0-4). See PROJECT_STATE.
- [x] **P0-4. Swap script, failure paths.** Confirm nobody gets both assets and every held payment comes back when the swap stops part-way (ARCHITECTURE.md, "If a swap stops part-way"):
  - [x] A: the maker stops after the trader settled. `recover` settles.
  - [x] B: the maker stops after the trader paid, before paying out. `recover` cancels.
  - [x] The maker stops before the trader paid. `recover` cancels.
  - [x] C: the trader never settles after the maker paid. Its node should give the cWBTC back about 4 h later (v0.10.1 source), then `recover` cancels. Started 2026-12-10 20:22 UTC; released 2026-12-11 about 00:22 UTC.
  - [x] D: a check fails before anyone settles. Both invoices are cancelled (P0-3 run 2).
  Docs: [Hold Invoice](https://www.fiber.world/docs/concept/payments/hold-invoice), [Payment Lifecycle](https://www.fiber.world/docs/concept/payments/payment-lifecycle), [Cross-Chain Hub](https://www.fiber.world/docs/res/cross-chain-htlc)
  Done 2026-12-11: all five cases verified on Testnet. See PROJECT_STATE.
- [x] **P0-5. Resolve open decisions O3 and O4** in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md): storage and price source. (O1, the service language, is decided: TypeScript, D11.)
  Done 2026-12-11: an append-only log file (D16) and Binance's public market data (D17).
- [x] **P0-6. Swap service.** Build the quote engine with quote expiry, the swap state machine with safe retries, storage, and the HTTP API.
  Done 2026-12-11: `npm run service` and `npm run trade` (D18). Success, expiry, no-payment and two restart runs verified on Testnet; see PROJECT_STATE.
- [x] **P0-7. Measure.** Run repeated swaps up to the in-flight limit. Record swaps per second, median and p95 swap time, and failure reasons.
  Done 2026-12-11: up to 32 swaps/s (125 at once, median 2.3 s). The real limit is about 90 payments in flight per channel, set by Fiber's pathfinding; past it, payments are refused with "no path found" and the swap is cancelled safely. A step-6 bug found on the way is fixed. See PROJECT_STATE.

## P1: product and submission

- [x] **P1-1. Resolve O2 and O5:** the web framework, and how browser traders reach the maker.
  Done 2026-12-11: Vite + React + TypeScript (D20); our own `/wss/` endpoint behind a Cloudflare tunnel (D21); hosting on a Google Cloud free-trial VM in Europe, at $1 or less (D22).
- [x] **P1-2. Check hold invoices in fiber-js v0.10.1:** creating with a payment hash only, and `settleInvoice`.
  Done 2026-12-11: fiber-js's typed API supports neither. The browser trader uses an ordinary invoice created with `P`, and only the maker keeps a hold invoice (D3). One swap verified on Testnet; see PROJECT_STATE.
- [x] **P1-3. Trader web app** (Chromium only: D23; buying, and selling back since D28). Done 2026-12-14:
  - [x] S1: can a trader accept a cWBTC channel without CKB of its own? No, so the browser node's own key pays the 185 CKB reserve (D24). See PROJECT_STATE
  - [x] W1: the `web/` scaffold, isolated in Chrome through Document-Isolation-Policy
  - [x] W2: browser Fiber node with fiber-js, its node key and CKB key stored and reused (D24), connected to our maker over `/ws/`
  - [x] W3: wallet connection through CCC, JoyID only, Testnet only
  - [x] W4: the CKB channel with external funding, funded and signed by JoyID (D25). Ready on Testnet 2026-12-11
  - [x] W4 follow-up: split the maker's CKB into several cells (D26). Done 2026-12-11
  - [x] W4 follow-up: shorten the server maker's funding timeout to 30 minutes (D36). Live on the server maker 2026-12-14
  - ~~W4 follow-ups: a cancel button for an opening left unsigned after a reload; find why the 20:12 opening stalled in the browser~~ Skipped 2026-12-14 by Felix ("Skip both, go to P1-5"). Known gaps: after a reload during signing, the page shows "Opening" for 5 minutes until Fiber drops the request; the 20:12 stall's cause is only partly known, and D36 now frees what such a stall holds
  - [x] W5: the wallet tops up the browser node for the cWBTC reserve, 260 CKB. Done 2026-12-11
  - [x] W6: the maker opens a capped, private cWBTC channel (0.001 cWBTC) only after the trader's CKB channel is ready. Ready on Testnet 2026-12-11
  - [x] the maker's pubkey built into the app, so the app checks it is talking to our maker: the peer check (W2) and the quote check. Done 2026-12-11
  - [x] quote and swap screens with clear status. First browser swap completed on Testnet 2026-12-11
  - [x] reconnecting after a dropped WebSocket (D21). Drop test passed on Testnet 2026-12-11
  - [x] the page in Felix's Trading App design (D27). Built 2026-12-12; Felix checked it in Chrome in a full run from a clean node, 2026-12-12
  - [x] selling cWBTC back for CKB (D28). Felix's sell from Chrome completed on Testnet 2026-12-12
  - [x] the header's wallet button and menu (D29). Built 2026-12-12; Felix checked it in Chrome in a full run from a clean node, 2026-12-12
  - [x] withdrawing to the wallet: a cooperative close of both channels, then the node's own CKB and cWBTC (D30). Felix's withdrawal from Chrome completed on Testnet 2026-12-12, and "Your balances" shows the cWBTC it returned
  - ~~the keys: passphrase encryption, an encrypted backup and a restore~~ Dropped 2026-12-12 by Felix: it puts a screen in front of every trader (D32)
  - [x] one browser node connecting, opening a channel and completing a swap through the Cloudflare tunnel (D21). Felix's full run on https://oppalix.felabs.dev worked, 2026-12-14
- [x] **P1-7. Deploy the maker** (added 2026-12-11; comes after P1-3 and before P1-5). Set up as decided in D22. Deployed and measured 2026-12-14:
  - [x] Felix creates the VM in Europe and the tunnel in Cloudflare. VM `oppalix-maker` (europe-west1), 2026-12-13; tunnel `oppalix`, 2026-12-14
  - [x] Check first: one request to our Binance price URL from the VM. HTTP 200 with both prices, 2026-12-13
  - [x] Install, each step approved first: `fnn` v0.10.1 in Docker with host networking (D5), a fresh maker key funded from the Mac maker and the cWBTC faucet, the swap service in Docker, and `cloudflared` as a service
  - [x] Put the web app on free static hosting: Cloudflare Pages at https://oppalix.felabs.dev (D33)
  - [x] Measure swap time and data use from the VM (D22): about 2.1 s per swap, and about 30 MB an hour whether or not anyone trades
- ~~**P1-4. Email sign-in (proposal):** research how users can sign in with an email address while keeping control of their keys, then decide O7 in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) and build it.~~ Removed for now by Felix, 2026-12-12: not part of the core flow.
- [ ] **P1-5. Test with real users** from the Nervos community and collect feedback.
- [ ] **P1-6. Finish quest fields 10 and 14** with real results, and submit by 2026-12-17 (deadline 2026-12-19).

## P2: after the core works

- ~~**P2-1. Lightning leg:** Fiber Cross-Chain Hub plus an LND node, on Testnet.~~ Roadmap only, by Felix 2026-12-15: it needs our own Lightning node and hub, and "this was not an infrastructure hackathon". How Oppalix would use a hub is in D37, for quest field 14.
- [ ] **P2-2. Research Payjoin-style privacy** against front-running. It isn't in the docs.
- [ ] **P2-3. Research order matching** between many traders.
- [ ] **P2-4. Research a BTC path that doesn't use wrapped assets.**
- [ ] **P2-5. Agentic trading:** software agents swap through the same swap API. Roadmap only, added by Felix 2026-12-16: not built before the deadline, and it goes into quest field 14. Fiber's docs list software agents as a use case ("Interactive and Autonomous Payments": Fiber Pay, FiberAgentPay). The command-line trader (`npm run trade`) already swaps from a script, so it's the starting point. Open question: the maker's 1% spread is the main cost of many small trades, since direct channel payments carry no Fiber fee.
- [ ] **P2-6. Research how traders can cash out their profits in full.** A research question, added by Felix 2026-12-16: no code changes before the deadline ("let's not touch a working code"). The problem: the maker can only pay a trader from its side of that trader's CKB channel, which holds only what the trader paid it, so after BTC rises more than about 2% a trader can't sell all their cWBTC back to CKB at once (nothing is lost; the rest stays as cWBTC). Two ideas from Felix so far:
  - **The maker matches each CKB deposit.** Fiber supports it, tested on the Mac (PROJECT_STATE, "Deposit matching test"). But the maker locks CKB for every trader, anyone can lock its CKB just by depositing, and the swap service would have to accept every new channel.
  - **The maker opens an extra CKB channel only when a trader is owed a payout,** the same way it opens the trader's cWBTC channel today. Less risk for the maker: its CKB is locked only for real payouts, and opening the first channel stays as it is. More to build: a second CKB channel per trader in the swap service and the app, and a test that Fiber pays through the right one. A big sale waits about 2 minutes for the new channel.
  - In both, the maker pays out what traders win, so it needs to plan for that risk.
- [ ] **P2-7. Research trading more tokens, on CKB and from other chains.** A research question, added by Felix 2026-12-16: Oppalix shouldn't trade only CKB and cWBTC. Not built before the deadline.
  - **Tokens on CKB.** Fiber's docs name only cWBTC on Testnet and no token on Mainnet; the default `udt_whitelist` is empty ([Network Resources](https://www.fiber.world/docs/quick-start/network-resources), [Config Reference](https://www.fiber.world/docs/operate/config-reference)). The v0.10.1 Testnet config template listed RUSD, which we replaced with cWBTC in P0-1. Each token needs a `udt_whitelist` entry on the maker and in the page's node config, a supply on the maker and a price ([Transfer Stablecoins](https://www.fiber.world/docs/quick-start/transfer-stablecoin)). Open question: each token is another channel for the trader, with another 185 CKB reserve and another opening step, which works against keeping Fiber out of sight.
  - **Tokens from other chains.** The docs cover only Bitcoin's Lightning Network, through the Cross-Chain Hub: wrapped BTC on CKB for BTC on Lightning, described as "demonstration" RPC methods and needing an LND node beside the maker ([Cross-Chain HTLC](https://www.fiber.world/docs/res/cross-chain-htlc), [CCH API](https://www.fiber.world/docs/api-reference/cross-chain/cch)). This overlaps P2-4. Ethereum and other chains, and bridges, aren't in the docs.
