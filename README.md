# Oppalix

Oppalix is a fast exchange where traders keep custody of their own funds. It's built on [Fiber Network](https://www.fiber.world/docs), the payment channel network on Nervos CKB.

Each trade is an off-chain payment inside a Fiber channel, so a trade doesn't wait for a block or pay an on-chain fee. Every swap is atomic: either both sides complete or neither does. Only the net balance is settled on CKB, when a channel closes.

> **Status: early build.** Two Fiber nodes (a maker and a trader) run locally on **CKB Testnet**. There's no swap code yet. See [PROJECT_STATE.md](PROJECT_STATE.md).

## What it does

- A trader opens a Fiber channel with the Oppalix market-maker node, either from a browser wallet or from their own Fiber node.
- The trader asks for a quote and swaps between CKB and a token. The first pair is **CKB ↔ cWBTC**, a Testnet token.
- Each swap uses **two hold invoices locked to the same payment hash**, so neither side can take both assets.
- Later: swaps to and from Bitcoin Lightning through Fiber's Cross-Chain Hub.
- **Proposed:** sign in with an email address, so new users can start without a crypto wallet. The approach isn't decided yet; see open decision O7 in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md).

**Who it's for:** active traders and market makers who want exchange-level speed without handing their funds to an exchange.

## How to run

Right now this sets up the two local Testnet nodes, task P0-1. It follows Fiber's [Transfer Stablecoins](https://www.fiber.world/docs/quick-start/transfer-stablecoin) guide and needs an **Apple Silicon Mac**. Run every command from the repo root.

### Prerequisites

| Need | Why |
|---|---|
| [`ckb-cli`](https://github.com/nervosnetwork/ckb-cli) | Creates each node's CKB account and key |
| Testnet CKB, at least 500 per node | From the [CKB faucet](https://faucet.nervos.org). A cWBTC channel reserves 185 CKB per side |
| Testnet cWBTC for the maker | From the [cWBTC faucet](https://faucet-cwbtc.ckb.dev/), which sends 100 cWBTC |
| Node.js with npm *(later)* | For the web app using `@nervosnetwork/fiber-js` |

### 1. Install the Fiber node

```bash
./scripts/install-fnn.sh
```

This downloads the official `fnn` v0.10.1 release (about 24 MB) into `bin/` and prints its version.

### 2. Create a key for each node

Do this twice: once for `maker`, once for `trader`. `account new` asks for an account password and prints a `lock_arg`.

```bash
ckb-cli --url https://testnet.ckbapp.dev/ account new
```

Then, inside `nodes/<node>/`:

```bash
mkdir -p ckb
ckb-cli --url https://testnet.ckbapp.dev/ account export --lock-arg <LOCK_ARG> --extended-privkey-path ./ckb/exported-key
sed -n '1{s/^0x//;p;}' ./ckb/exported-key > ./ckb/key   # 64 hex characters, no 0x
chmod 600 ./ckb/key
rm ./ckb/exported-key   # plain-text copy; the node only needs ckb/key
```

Git ignores everything in `nodes/*/` except `config.yml`, so keys can't be committed.

### 3. Fund the addresses

Get each node's `ckt1…` Testnet address, then use the faucets above:

```bash
ckb-cli --url https://testnet.ckbapp.dev/ util key-info --privkey-path nodes/maker/ckb/key
```

### 4. Start the nodes

Use one terminal for each node:

```bash
./scripts/start-node.sh maker
./scripts/start-node.sh trader
```

The script asks for the node's password, with hidden input. On the first start it asks twice, and `fnn` then encrypts `ckb/key` with that password. Every later start needs the same password.

| Node | P2P | RPC (localhost only) | Config |
|---|---|---|---|
| maker | `0.0.0.0:8228` | `127.0.0.1:8227` | [nodes/maker/config.yml](nodes/maker/config.yml) |
| trader | `127.0.0.1:8238` | `127.0.0.1:8237` | [nodes/trader/config.yml](nodes/trader/config.yml) |

### 5. Check them and connect them

```bash
bin/fnn-cli info                                   # maker: version 0.10.1, pubkey, cWBTC in udt_cfg_infos
bin/fnn-cli --url http://127.0.0.1:8237 info       # trader
bin/fnn-cli --url http://127.0.0.1:8237 peer connect_peer --address "/ip4/127.0.0.1/tcp/8228" --pubkey <MAKER_PUBKEY> --save false
bin/fnn-cli peer list_peers                        # the trader's pubkey should be listed
```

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
