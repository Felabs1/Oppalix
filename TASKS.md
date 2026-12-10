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
  Done 2026-12-10: `npm run swap` completes in about 1.1 s with capped locks (16 h / 6 h 40 min). See PROJECT_STATE.
- [ ] **P0-4. Swap script, failure paths.** Confirm all funds come back when:
  - the trader stops after paying the maker's invoice;
  - the maker stops before paying the trader's invoice;
  - the trader holds the secret until expiry. With our settings (D13) the maker's payment returns after 6 h 40 min, so this test runs for hours.
- [ ] **P0-5. Resolve open decisions O3 and O4** in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md): storage and price source. (O1, the service language, is decided: TypeScript, D11.)
- [ ] **P0-6. Swap service.** Build the quote engine with quote expiry, the swap state machine with safe retries, storage, and the HTTP API.
- [ ] **P0-7. Measure.** Run repeated swaps up to the in-flight limit. Record swaps per second, median and p95 swap time, and failure reasons.

## P1: product and submission

- [ ] **P1-1. Resolve O2 and O5:** the web framework, and how browser traders reach the maker.
- [ ] **P1-2. Check hold invoices in fiber-js v0.10.1:** creating with a payment hash only, and `settleInvoice`.
- [ ] **P1-3. Trader web app:**
  - wallet connection through CCC
  - browser Fiber node with fiber-js
  - opening channels with external funding
  - quote and swap screens with clear status
- [ ] **P1-4. Email sign-in (proposal):** research how users can sign in with an email address while keeping control of their keys, then decide O7 in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) and build it.
- [ ] **P1-5. Test with real users** from the Nervos community and collect feedback.
- [ ] **P1-6. Finish quest fields 10 and 14** with real results, and submit by 2026-12-17 (deadline 2026-12-19).

## P2: after the core works

- [ ] **P2-1. Lightning leg:** Fiber Cross-Chain Hub plus an LND node, on Testnet.
- [ ] **P2-2. Research Payjoin-style privacy** against front-running. It isn't in the docs.
- [ ] **P2-3. Research order matching** between many traders.
- [ ] **P2-4. Research a BTC path that doesn't use wrapped assets.**
