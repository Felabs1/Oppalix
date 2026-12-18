# Oppalix

Trade CKB for Bitcoin on CKB in about two seconds, without handing your funds to anyone.

Live on CKB Testnet: **https://oppalix.felabs.dev**

[![Watch the Oppalix demo on YouTube](https://img.youtube.com/vi/N71U5o8t-KQ/maxresdefault.jpg)](https://youtu.be/N71U5o8t-KQ)

The 5-minute demo: a short pitch, then one full trade on the live site. Click the picture to watch it on YouTube.

## What it is

Centralized exchanges are fast, but they hold your money. On-chain exchanges let you keep it, but every trade waits for a block and pays a network fee.

Oppalix keeps the speed and lets you keep your funds. Your money sits in a [Fiber](https://www.fiber.world/docs) payment channel that only you and the market maker can move. Each trade is an off-chain payment inside that channel: about two seconds, no network fee, and either both sides happen or neither does. When you're done, everything goes back to your own wallet.

The first pair is CKB ↔ cWBTC, a Bitcoin token on CKB Testnet.

You don't install a node or write down a seed phrase. The page runs its own Fiber node, and you sign in with a JoyID passkey.

## How it uses Fiber

```
Your browser                                 Oppalix server
  Oppalix page  ───────── HTTPS ─────────►  swap service (quotes, swaps)
  Fiber node (fiber-js) ◄── WebSocket ──►  Fiber node (the market maker)
  JoyID wallet (signs)
```

**Setup, once.**

1. Your browser's node opens a CKB channel to the maker. JoyID funds it and signs the funding transaction ([external funding](https://www.fiber.world/docs/concept/channels/external-funding)).
2. Your wallet sends 260 CKB to your browser node. A token channel needs a 185 CKB reserve from each side ([Transfer Stablecoins](https://www.fiber.world/docs/quick-start/transfer-stablecoin)).
3. The maker opens a cWBTC channel to your node. No signature needed.

**A trade is an atomic swap.**

1. Your node picks a secret and makes an invoice for the cWBTC, locked to the secret's hash.
2. The maker answers with a [hold invoice](https://www.fiber.world/docs/concept/payments/hold-invoice) for your CKB, locked to the same hash.
3. You pay the CKB. The maker can't collect it yet, because it doesn't know the secret.
4. The maker pays your cWBTC invoice. Your node accepts it, and that reveals the secret.
5. The maker uses the secret to collect your CKB.

If a swap stops before step 4, both invoices are cancelled and your CKB comes back.

**Withdrawing** closes both channels cooperatively, straight to your JoyID wallet. Then your node sends back the CKB it still holds.

## Try it

You need:

- desktop Chrome or Edge. The page's Fiber node needs browser features that others don't have yet ([WASM node](https://www.fiber.world/docs/build/sdk/wasm-node)).
- a JoyID wallet with about 500 Testnet CKB, from https://faucet.nervos.org

Then:

1. Open https://oppalix.felabs.dev and click **Open the app**. Wait a few seconds for the maker to show as connected.
2. **Connect wallet** and choose JoyID.
3. **Open your CKB channel.** The minimum is 200 CKB: 100 to trade with, and a 100 CKB reserve you get back. Sign in JoyID, then wait 1–2 minutes for CKB to confirm it.
4. Send your node 260 CKB (one JoyID signature), then **Open your cWBTC channel**. Another 1–2 minutes.
5. Type an amount of CKB, check the quote, and press **Buy**. The Sell tab sells cWBTC back.
6. To get your funds back: wallet menu → **Your profile** → **Withdraw**. When the channels have closed, press **Send to my wallet**.

You can follow every transaction on https://testnet.explorer.nervos.org.

Before a trade, the Buy card shows the live quote:

![The Oppalix trading page: the cWBTC/CKB price chart and the Buy card](docs/images/trading.webp)

After it, the swap window shows each step and what you got:

![A finished swap: each step ticked, then "You got 0.00000027 cWBTC for 9.71310408 CKB"](docs/images/swap.webp)

Keep one Oppalix tab open, and keep it open while signing and swapping. Your node's keys live in that browser, so withdraw before you clear its data or switch browsers.

## Run it on your own machine

This runs your own market maker, swap service and web app on CKB Testnet. The trader is still the browser page.

You need:

- an Apple Silicon Mac (the install script downloads Fiber's macOS build)
- Node.js 24 or newer
- [ckb-cli](https://github.com/nervosnetwork/ckb-cli), to create the maker's key
- Chrome, and a JoyID wallet with Testnet CKB, as above
- for the maker: at least 1,000 Testnet CKB from https://faucet.nervos.org and 100 cWBTC from https://faucet-cwbtc.ckb.dev/

### 1. Install

```bash
git clone https://github.com/Felabs1/Oppalix.git
cd Oppalix
npm ci
npm --prefix web ci
./scripts/install-fnn.sh
```

The last line downloads Fiber's official `fnn` v0.10.1 (about 24 MB) into `bin/`.

### 2. Create the maker's key

```bash
ckb-cli --url https://testnet.ckbapp.dev/ account new
```

It asks for a password and prints a `lock_arg`. Then:

```bash
mkdir -p nodes/maker/ckb
ckb-cli --url https://testnet.ckbapp.dev/ account export --lock-arg <LOCK_ARG> --extended-privkey-path nodes/maker/ckb/exported-key
sed -n '1{s/^0x//;p;}' nodes/maker/ckb/exported-key > nodes/maker/ckb/key
chmod 600 nodes/maker/ckb/key
rm nodes/maker/ckb/exported-key
ckb-cli --url https://testnet.ckbapp.dev/ util key-info --privkey-path nodes/maker/ckb/key
```

The last command shows the maker's `ckt1…` address. Send it CKB and cWBTC from the two faucets.

Git ignores everything in `nodes/*/` except `config.yml`, so the key can't be committed.

### 3. Start the maker

```bash
./scripts/start-node.sh maker
```

It asks for a password for the node's key, twice the first time, and Fiber encrypts the key with it. Keep this terminal open.

In a new terminal, get the maker's pubkey:

```bash
bin/fnn-cli info
```

The maker's settings are in [nodes/maker/config.yml](nodes/maker/config.yml): Fiber's Testnet template, with cWBTC added to `udt_whitelist`.

### 4. Point the web app at your maker

Create `web/.env.development.local` with your maker's pubkey:

```
VITE_MAKER_PUBKEY=<pubkey from fnn-cli info>
```

The page refuses to trade with any other maker.

### 5. Start the swap service and the web app

```bash
npm run service
```

```bash
npm --prefix web run dev
```

Run each in its own terminal. The service needs internet access for Binance's prices. Open http://127.0.0.1:5173/app/ in Chrome and follow **Try it** from step 2. The landing page is at http://127.0.0.1:5173.

### Settings

| Part | Setting | Default |
|---|---|---|
| Swap service | `MAKER_RPC`: the maker's RPC | `http://127.0.0.1:8227` |
| | `PORT` | `8300` |
| | `SWAP_LOG`: every swap's progress, resumed after a restart | `data/swaps.log` |
| | `ALLOWED_ORIGIN`: the one website allowed to call the API | none (the dev server proxies `/api`) |
| Web app | `VITE_MAKER_PUBKEY` | our development maker |
| | `VITE_MAKER_ADDRESS` | `/ip4/127.0.0.1/tcp/8228/ws` |
| | `VITE_SERVICE_URL` | `/api` |

The live site is built with [web/.env.production](web/.env.production):

```
VITE_MAKER_PUBKEY=0347e2fd758a4457f2be8f88b8b9ba60fad7efa134bf1227cde44b6a0ecb494f3a
VITE_MAKER_ADDRESS=/dns4/oppalix-fiber.felabs.dev/tcp/443/wss
VITE_SERVICE_URL=https://oppalix-api.felabs.dev
```

### Checks

```bash
npm run typecheck
npm run lint
npm test
npm --prefix web run build
```

<details>
<summary><b>Optional: trade from the command line</b></summary>

A second native node can stand in for the trader. It's how we tested the swap and its failure cases before the web app existed.

1. Repeat steps 2 and 3 with `trader` in place of `maker`, and fund it with at least 1,500 Testnet CKB. Its RPC is `127.0.0.1:8237`.
2. Connect it to the maker:

   ```bash
   bin/fnn-cli --url http://127.0.0.1:8237 peer connect_peer --address "/ip4/127.0.0.1/tcp/8228" --pubkey <MAKER_PUBKEY> --save false
   ```

3. Open a 1,000 CKB channel from the trader, and a 50 cWBTC channel from the maker. Wait until both show `ChannelReady` in `channel list_channels`, about 1–2 minutes.

   ```bash
   bin/fnn-cli --url http://127.0.0.1:8237 channel open_channel --pubkey <MAKER_PUBKEY> --funding-amount 100000000000 --public true
   bin/fnn-cli channel open_channel --pubkey <TRADER_PUBKEY> --funding-amount 5000000000 --public true --funding-udt-type-script '{"code_hash":"0x25c29dc317811a6f6f3985a7a9ebc4838bd388d19d0feeecf0bcd60f6c0975bb","hash_type":"type","args":"0x9a1086531ed6dc69e0bd44cef5278e03faf3015b31aff60b08fb87663ce8507100000000"}'
   ```

4. Trade:

   ```bash
   npm run swap                  # one swap straight between the two nodes
   npm run trade -- 10           # spend up to 10 CKB through the swap service
   npm run trade -- --sell 30    # sell 30 cWBTC units back
   ```

5. Break things on purpose:

   ```bash
   npm run trade -- 10 --no-pay                  # never pay: the service cancels after 60 s
   npm run trade -- 10 --pause-before-pay 25     # restart the service during the pause
   STOP_AFTER=5 npm run swap                     # stop mid-swap; prints the payment hash
   npm run status -- <HASH>
   npm run recover -- <HASH>                     # the maker settles, cancels or waits
   ```

6. Measure: `npm run measure -- --sequential 20 --bursts 10,25,50`

</details>

## What's in the repo

```
web/       the landing page (/) and the trader's web app (/app/): React, fiber-js, and CCC for JoyID
swap/      the maker's side: swap protocol, pricing, swap service, command-line tools
nodes/     Fiber node settings: maker, trader, and the live server's maker
scripts/   install Fiber, start a node
docs/      architecture, decisions, test results, tasks
```

## Limits of this version

### Choices we made for the hackathon

- **CKB Testnet only,** so nobody risks real money while trying it.
- **One pair and one market maker:** CKB ↔ cWBTC, with a maker we run. More tokens come next.
- **Prices from Binance, plus a 1% spread for the maker.** If Binance can't be reached, the service stops quoting instead of guessing.
- **Desktop Chrome and Edge only.** The page's Fiber node needs browser features only they have for now.
- **No passphrase or key backup for your node,** so traders never see a key screen. The keys stay in your browser, and clearing its data with channels open can lose your funds, so withdraw first. A key backup comes before mainnet.
- **No login or rate limit on the swap API yet.** They come before mainnet.
- **Setup takes a few minutes.** Opening the two channels waits for CKB blocks, and it uses about 460 CKB, which you get back when you withdraw. After that, each trade takes about two seconds.

### Known issues, and what's next

- **Selling everything back after a big rise.** The maker pays a seller only from that trader's own channel, so after BTC rises more than about 2%, you can't sell all your cWBTC back at once. The quote is refused before anything moves. Next: we're researching two ways for the maker to pay out in full.
- **Reloading while JoyID signs.** The page then shows "Opening" for up to 5 minutes, until Fiber drops the request. Next: a cancel button for that case.
- **"Send to my wallet" can fail the first time** with "TransactionFailedToResolve". Refreshing the page and trying again works. Next: find and fix the cause.

The live demo depends on outside services: the public CKB Testnet RPC, Binance, JoyID, and our server behind a Cloudflare tunnel.

## Read more

- [Architecture](docs/ARCHITECTURE.md): the parts, and the swap step by step
- [Technical decisions](docs/TECHNICAL_DECISIONS.md): why it's built this way
- [Project state](docs/PROJECT_STATE.md): what we tested, with results and transaction hashes
- [Tasks](docs/TASKS.md): what's next

Built from the [Fiber docs](https://www.fiber.world/docs) and the [Nervos docs](https://docs.nervos.org).
