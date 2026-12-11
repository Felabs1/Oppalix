// The browser node's two keys, made once and reused on every start (D24):
// - the node key (fiberKeyPair) is the node's identity, so its channels belong to it;
// - the CKB key holds the CKB the wallet tops up for the cWBTC channel's reserve.
// fiber-js makes a fresh random CKB key on every start if it isn't given one, and the docs say
// generated keys must be stored, not regenerated: https://www.fiber.world/docs/build/sdk/wasm-node
// Known gap (D24): they're stored unencrypted in this site's local storage, with no backup yet.

export type NodeKeys = { fiberKeyPair: Uint8Array; ckbSecretKey: Uint8Array };

/** The two keys stored under `prefix`; any that are missing are made with `makeKey` and stored. */
export function loadOrCreateKeys(storage: Storage, prefix: string, makeKey: () => Uint8Array): NodeKeys {
  return {
    fiberKeyPair: loadOrCreate(storage, `${prefix}:fiber-key`, makeKey),
    ckbSecretKey: loadOrCreate(storage, `${prefix}:ckb-key`, makeKey),
  };
}

function loadOrCreate(storage: Storage, name: string, makeKey: () => Uint8Array): Uint8Array {
  const stored = storage.getItem(name);
  if (stored !== null) return fromKeyHex(stored, name);
  const key = makeKey();
  if (key.length !== 32) throw new Error(`a new key must be 32 bytes, got ${key.length}`);
  storage.setItem(name, toKeyHex(key));
  return key;
}

function toKeyHex(key: Uint8Array): string {
  return Array.from(key, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function fromKeyHex(hex: string, name: string): Uint8Array {
  // Never put the stored value in the message: it's a private key.
  if (!/^[0-9a-f]{64}$/.test(hex)) throw new Error(`the stored key "${name}" isn't 32 bytes of hex`);
  return Uint8Array.from(hex.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
}
