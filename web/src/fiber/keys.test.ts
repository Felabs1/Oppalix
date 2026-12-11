import assert from "node:assert/strict";
import { test } from "node:test";
import { loadOrCreateKeys } from "./keys.ts";

/** An in-memory stand-in for the browser's localStorage. */
function memoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (name) => items.get(name) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (name) => items.delete(name),
    setItem: (name, value) => items.set(name, value),
  };
}

/** Makes keys 1,1,1… then 2,2,2… and so on, counting how many it made. */
function countingKeyMaker() {
  const maker = () => new Uint8Array(32).fill(++maker.made);
  maker.made = 0;
  return maker;
}

test("the first start makes and stores two different keys", () => {
  const storage = memoryStorage();
  const makeKey = countingKeyMaker();
  const keys = loadOrCreateKeys(storage, "test", makeKey);
  assert.equal(makeKey.made, 2);
  assert.notDeepEqual(keys.fiberKeyPair, keys.ckbSecretKey);
  assert.equal(storage.getItem("test:fiber-key"), "01".repeat(32));
  assert.equal(storage.getItem("test:ckb-key"), "02".repeat(32));
});

test("later starts reuse the stored keys", () => {
  const storage = memoryStorage();
  const first = loadOrCreateKeys(storage, "test", countingKeyMaker());
  const makeKey = countingKeyMaker();
  const second = loadOrCreateKeys(storage, "test", makeKey);
  assert.equal(makeKey.made, 0);
  assert.deepEqual(second, first);
});

test("prefixes keep nodes apart", () => {
  const storage = memoryStorage();
  const makeKey = countingKeyMaker();
  const a = loadOrCreateKeys(storage, "a", makeKey);
  const b = loadOrCreateKeys(storage, "b", makeKey);
  assert.notDeepEqual(a.fiberKeyPair, b.fiberKeyPair);
});

test("a damaged stored key is refused, without showing its value", () => {
  const storage = memoryStorage();
  storage.setItem("test:fiber-key", "not-a-key");
  assert.throws(
    () => loadOrCreateKeys(storage, "test", countingKeyMaker()),
    (error: Error) => {
      assert.match(error.message, /test:fiber-key/);
      assert.doesNotMatch(error.message, /not-a-key/);
      return true;
    },
  );
});

test("a key maker that returns the wrong length is refused", () => {
  assert.throws(() => loadOrCreateKeys(memoryStorage(), "test", () => new Uint8Array(31)), /32 bytes/);
});
