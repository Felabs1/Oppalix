import assert from "node:assert/strict";
import { test } from "node:test";
import { type LinkNode, MakerLink, retryDelayMs } from "./maker-link.ts";

const NOW = 1_000_000;

/** A stand-in node: the maker is a peer once `connect` has worked; `failures` connects fail first. */
function fakeNode(peer: boolean, failures = 0) {
  const counts = { connects: 0 };
  const node: LinkNode = {
    isMakerPeer: async () => peer,
    connect: async () => {
      counts.connects += 1;
      if (counts.connects <= failures) throw new Error("the maker didn't answer");
      peer = true;
    },
  };
  return { node, counts, drop: () => (peer = false) };
}

test("waits 1, 2, 4, 8, 16 s, then 30 s from then on", () => {
  assert.deepEqual(
    [1, 2, 3, 4, 5, 6, 7, 50].map(retryDelayMs),
    [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000],
  );
});

test("the maker is already a peer: connected, nothing dialled, next check in 5 s", async () => {
  const { node, counts } = fakeNode(true);
  const link = new MakerLink(node, () => NOW);
  await link.check();
  assert.deepEqual(link.getStatus(), { state: "connected" });
  assert.equal(counts.connects, 0);
  assert.equal(link.nextCheckInMs(), 5_000);
});

test("two failed tries back off, the third connects, and a later drop starts again at 1 s", async () => {
  const fake = fakeNode(false, 2);
  const link = new MakerLink(fake.node, () => NOW);
  await link.check();
  assert.deepEqual(link.getStatus(), {
    state: "reconnecting",
    attempt: 1,
    nextTryAtMs: NOW + 1_000,
    error: "the maker didn't answer",
  });
  assert.equal(link.nextCheckInMs(), 1_000);
  await link.check();
  assert.equal(link.nextCheckInMs(), 2_000);
  await link.check();
  assert.deepEqual(link.getStatus(), { state: "connected" });

  fake.drop();
  fake.node.connect = async () => {
    throw new Error("offline");
  };
  await link.check();
  assert.equal(link.nextCheckInMs(), 1_000);
});

test("checks made while one runs share it: the maker is dialled once", async () => {
  const { node, counts } = fakeNode(false);
  const link = new MakerLink(node, () => NOW);
  await Promise.all([link.check(), link.check(), link.check()]);
  assert.equal(counts.connects, 1);
});

test("listeners hear changes, not repeated checks that stay connected", async () => {
  const { node } = fakeNode(true);
  const link = new MakerLink(node, () => NOW);
  let heard = 0;
  link.subscribe(() => heard++);
  await link.check();
  await link.check();
  assert.equal(heard, 1);
});
