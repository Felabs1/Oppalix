# Oppalix

Oppalix is a fast exchange where traders keep custody of their own funds. It's built on [Fiber Network](https://www.fiber.world/docs), the payment channel network on Nervos CKB.

Each trade is an off-chain payment inside a Fiber channel, so a trade doesn't wait for a block or pay an on-chain fee. Every swap is atomic: either both sides complete or neither does. Only the net balance is settled on CKB, when a channel closes.

> **Status: planning.** There's no code yet. Everything runs on **CKB Testnet**. See [PROJECT_STATE.md](PROJECT_STATE.md).

## What it does

- A trader opens a Fiber channel with the Oppalix market-maker node, either from a browser wallet or from their own Fiber node.
- The trader asks for a quote and swaps between CKB and a token. The first pair is **CKB ↔ cWBTC**, a Testnet token.
- Each swap uses **two hold invoices locked to the same payment hash**, so neither side can take both assets.
- Later: swaps to and from Bitcoin Lightning through Fiber's Cross-Chain Hub.
- **Proposed:** sign in with an email address, so new users can start without a crypto wallet. The approach isn't decided yet; see open decision O7 in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md).

**Who it's for:** active traders and market makers who want exchange-level speed without handing their funds to an exchange.

## How to run

Nothing can be run yet. This section will be filled in as each component is built; see [TASKS.md](TASKS.md).

Prerequisites, taken from the Fiber docs:

| Need | Why | Source |
|---|---|---|
| Docker v20.10 or newer | Runs the Fiber node (`fnn` v0.10.1) | [Run a Native Node (Docker)](https://www.fiber.world/docs/quick-start/run-a-node/docker) |
| A CKB Testnet private key for each node | Stored at `<data-dir>/ckb/key` as 64 hex characters, **no `0x` prefix** | same page |
| Testnet CKB | From the [CKB faucet](https://faucet.nervos.org). The docs suggest at least 500 Testnet CKB per node for a cWBTC channel | [Transfer Stablecoins](https://www.fiber.world/docs/quick-start/transfer-stablecoin) |
| Testnet cWBTC | From the [cWBTC faucet](https://faucet-cwbtc.ckb.dev/) (sends 100 cWBTC) | same page |
| Node.js with npm, and a browser build tool such as Vite | For the web app using `@nervosnetwork/fiber-js` | [Run a WASM Node](https://www.fiber.world/docs/quick-start/run-a-node/fiberjs) |

## Documents

| File | Contents |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, modules and how they communicate |
| [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md) | Why we chose the main technologies and patterns, and which decisions are still open |
| [PROJECT_STATE.md](PROJECT_STATE.md) | What's implemented, what's broken and what's next |
| [TASKS.md](TASKS.md) | Remaining work, in priority order |

## Documentation we rely on

- Fiber Network: https://www.fiber.world/docs
- Nervos CKB: https://docs.nervos.org

The project follows these official docs. Anything they don't cover is marked as an open question or a research item, not stated as fact.
