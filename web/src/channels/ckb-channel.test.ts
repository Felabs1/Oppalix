import assert from "node:assert/strict";
import { test } from "node:test";
import { checkWalletCovers, MIN_CHANNEL_CKB, parseChannelCkb } from "./ckb-channel.ts";

test("whole CKB amounts from the minimum up are accepted", () => {
  assert.equal(parseChannelCkb("200"), 200n);
  assert.equal(parseChannelCkb(" 1000 "), 1000n);
  assert.equal(MIN_CHANNEL_CKB, 200n);
});

test("amounts below the minimum are refused, naming the minimum", () => {
  assert.throws(() => parseChannelCkb("199"), /at least 200 CKB/);
  assert.throws(() => parseChannelCkb("0"), /at least 200 CKB/);
});

test("anything but a whole number is refused", () => {
  for (const text of ["", "abc", "250.5", "-300", "1e3", "0x100"]) {
    assert.throws(() => parseChannelCkb(text), /whole number/, text);
  }
});

test("a wallet with the channel's CKB plus room for the fee passes the check", () => {
  assert.doesNotThrow(() => checkWalletCovers(200_00_100_000n, 200n));
  assert.doesNotThrow(() => checkWalletCovers(98_054_99_995_640n, 1000n));
});

test("a wallet short of the channel's CKB is stopped before the maker is asked, naming both amounts", () => {
  // The tester's first tries, 2026-12-16: Fiber needed 200.00001377 CKB and the wallet had less.
  assert.throws(
    () => checkWalletCovers(150_00_000_000n, 200n),
    /^Error: Your wallet has 150 CKB free, and this channel needs 200 CKB plus a small fee\. Get free Testnet CKB at faucet\.nervos\.org\.$/,
  );
  assert.throws(() => checkWalletCovers(200_00_000_000n, 200n), /needs 200 CKB plus a small fee/);
});

test("putting in less is suggested only when the wallet could fund the smallest channel", () => {
  assert.throws(() => checkWalletCovers(250_50_000_000n, 300n), /250\.5 CKB free.*, or put in less\.$/);
  assert.throws(() => checkWalletCovers(199_00_000_000n, 300n), /faucet\.nervos\.org\.$/);
});
