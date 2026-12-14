// Our maker node, and connecting to it. Its pubkey is built into the app, and the app only counts
// the maker as connected once the node's peer list shows that pubkey, whoever answers at the address.
import type { Fiber } from "@nervosnetwork/fiber-js";
import { sameHex } from "../../../swap/units/hex.ts";
import { buildSetting } from "../build-setting.ts";

/** The server maker in a production build (web/.env.production, P1-7), else the Mac's maker (nodes/maker). */
export const MAKER = {
  pubkey: buildSetting("VITE_MAKER_PUBKEY") ?? "02d42789b34aa9d38b63ddb2332eb4e5d1d1e537538961572bf3cdf256521d2686",
  // /ws/ only for local development; an HTTPS page must use /wss/ (D21, docs: WASM Node)
  address: buildSetting("VITE_MAKER_ADDRESS") ?? "/ip4/127.0.0.1/tcp/8228/ws",
};

const CONNECT_TIMEOUT_MS = 15_000;
const POLL_MS = 250;

/** Connects to the maker and waits until it's a peer. Throws if it doesn't show up in time. */
export async function connectToMaker(fiber: Fiber): Promise<void> {
  if (await isMakerPeer(fiber)) return;
  await fiber.connectPeer({ address: MAKER.address, save: false });
  const deadline = Date.now() + CONNECT_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (await isMakerPeer(fiber)) return;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
  throw new Error(`the maker (${MAKER.address}) didn't connect within ${CONNECT_TIMEOUT_MS / 1000} s`);
}

export async function isMakerPeer(fiber: Fiber): Promise<boolean> {
  const { peers } = await fiber.listPeers();
  return peers.some((peer) => sameHex(peer.pubkey, MAKER.pubkey));
}
