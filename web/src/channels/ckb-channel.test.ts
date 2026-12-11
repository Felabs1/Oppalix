import assert from "node:assert/strict";
import { test } from "node:test";
import { MIN_CHANNEL_CKB, parseChannelCkb } from "./ckb-channel.ts";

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
