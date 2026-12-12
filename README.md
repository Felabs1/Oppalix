# Oppalix

Oppalix is a fast exchange where traders keep custody of their own funds. It's built on [Fiber Network](https://www.fiber.world/docs), the payment channel network on Nervos CKB.

Each trade is an off-chain payment inside a Fiber channel, so a trade doesn't wait for a block or pay an on-chain fee. Every swap is atomic: either both sides complete or neither does. Only the net balance is settled on CKB, when a channel closes.

> **Status: early build.** Two Fiber nodes (a maker and a trader) run locally on **CKB Testnet**, and a script runs a complete atomic swap between them in about a second. There's no swap service or web app yet. See [PROJECT_STATE.md](PROJECT_STATE.md).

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
| Node.js 24 or newer, with npm | Runs the swap script (TypeScript, run directly by Node), and later the web app |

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

### 6. Open the channels

A swap needs two channels, each funded by the side that pays through it. Both commands come from the Fiber docs. This only needs doing once: the channels stay open across restarts, but run step 5's `connect_peer` again after a restart.

**CKB channel, opened by the trader.** This follows [Basic Transfer](https://www.fiber.world/docs/quick-start/basic-transfer). The amount is in shannons: 100000000000 = 1,000 CKB.

```bash
bin/fnn-cli --url http://127.0.0.1:8237 channel open_channel --pubkey <MAKER_PUBKEY> --funding-amount 100000000000 --public true
```

**cWBTC channel, opened by the maker.** This follows [Transfer Stablecoins](https://www.fiber.world/docs/quick-start/transfer-stablecoin). The amount is in raw cWBTC units: 5000000000 = 50 cWBTC.

```bash
bin/fnn-cli channel open_channel --pubkey <TRADER_PUBKEY> --funding-amount 5000000000 --public true --funding-udt-type-script '{"code_hash":"0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb","hash_type":"type","args":"0x9a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000"}'
```

Each node accepts the other's request automatically. Then wait until `state.state_name` is `ChannelReady` on both nodes, which took about 1–2 minutes for us:

```bash
bin/fnn-cli channel list_channels
bin/fnn-cli --url http://127.0.0.1:8237 channel list_channels
```

### 7. Run a swap

Both nodes must be running and connected (step 5), with the channels from step 6.

```bash
npm install        # dev-only: TypeScript, Node types and Biome
npm run typecheck  # tsc --noEmit, strict, no unused code
npm run lint       # Biome: formatting, lint rules, import order (npm run lint:fix applies fixes)
npm test           # the swap's safety checks and recovery rules
npm run swap       # one swap: the trader pays 10 CKB for 0.1 cWBTC
```

`npm run swap` prints all 8 steps of the swap (see [ARCHITECTURE.md](ARCHITECTURE.md), "Swap flow"), both payment locks, and the channel balances before and after. It exits with an error if any check fails, after cancelling both invoices so nothing stays locked.

### 8. Test a swap that stops part-way

```bash
STOP_AFTER=5 npm run swap         # stop after step 5 (4 to 7 allowed), as if the process crashed; prints H
npm run status -- <H>             # where the swap stands on both nodes (add --watch to log changes)
npm run recover -- <H>            # the maker settles, cancels or waits (add --watch to keep waiting)
```

`recover` never prints the secret `P`. Run it only when nothing else is working on that hash, including the swap service.

### 9. Run the swap service

```bash
npm run service      # the maker's swap service on http://127.0.0.1:8300; keep it running
npm run trade -- 10  # in another terminal: the trader spends up to 10 CKB through the service
npm run trade -- --sell 30  # or sells 30 cWBTC units back for CKB (D28)
```

The service prices swaps from Binance (an internet connection is needed), logs every swap to `data/swaps.log` (git-ignored), and on start resumes any swap that hadn't finished. `trade` prints each step, then checks that the channel balances moved exactly as quoted. To test failures:

```bash
npm run trade -- 10 --no-pay                 # never pay: the service cancels after its 60 s window
npm run trade -- 10 --pause-before-pay 25    # stop and restart the service during the pause
npm run trade -- 10 --pause-before-settle 25 # same, after the maker has paid out
```

The API and its settings are in [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md), D18. `PORT` and `SWAP_LOG` change the port and the log file.

### 10. Measure swaps

With the service running and no other swaps going on:

```bash
npm run measure -- --sequential 20 --bursts 10,25,50   # every swap spends 1 CKB
npm run measure -- --held 126                          # all in flight together, past the in-flight cap
```

A burst starts its swaps at once, but the early ones finish while later ones start. In a held round each swap waits after receiving its cWBTC until the others have too (or failed, or 30 s passed), so they're all in flight together. Its swap times include that wait.

For each round it prints the completed count, swaps per second, median and p95 swap time, each stage's median and any failures. It also checks that nothing is left held and that the balances moved exactly as quoted. Every swap's timings are saved to `data/measure-<time>.json`. How it measures, and what the numbers don't show: [TECHNICAL_DECISIONS.md](TECHNICAL_DECISIONS.md), D19.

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
