// Starts this page's Fiber node, once. The docs' start sequence: load the YAML config, then
// start(config, node key, CKB key, chain spec, log level, database prefix).
// https://www.fiber.world/docs/build/sdk/wasm-node
import { Fiber, randomSecretKey } from "@nervosnetwork/fiber-js";
import { loadOrCreateKeys } from "./keys.ts";
import { holdTabLock } from "./tab-lock.ts";

// Names the IndexedDB stores, the stored keys and the tab lock, so Testnet and Mainnet nodes never mix.
const NODE_NAME = "oppalix-testnet";
const CONFIG_URL = "/fiber-testnet.yml";

let started: Promise<Fiber> | undefined;
let ckbKey: Uint8Array | undefined;

/** This page's node, started on the first call. A Fiber instance can only start once (docs). */
export function startNode(): Promise<Fiber> {
  started ??= start();
  return started;
}

async function start(): Promise<Fiber> {
  if (!(await holdTabLock(NODE_NAME))) {
    throw new Error("Oppalix is already open in another tab. Close it there, then reload this page.");
  }
  const response = await fetch(CONFIG_URL);
  if (!response.ok) throw new Error(`couldn't load the node config ${CONFIG_URL}: HTTP ${response.status}`);
  const config = await response.text();
  const keys = loadOrCreateKeys(localStorage, NODE_NAME, randomSecretKey);
  const fiber = new Fiber();
  await fiber.start(config, keys.fiberKeyPair, keys.ckbSecretKey, undefined, "info", NODE_NAME);
  ckbKey = keys.ckbSecretKey;
  return fiber;
}

/** The started node's own CKB key, to send what it holds back to the wallet (D30). Never show or log it. */
export async function nodeCkbKey(): Promise<Uint8Array> {
  await startNode();
  if (!ckbKey) throw new Error("the node started without its CKB key");
  return ckbKey;
}
