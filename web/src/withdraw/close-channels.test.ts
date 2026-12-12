import assert from "node:assert/strict";
import { test } from "node:test";
import type { Channel, Fiber } from "@nervosnetwork/fiber-js";
import { canClose, closeChannel, closeError, closingOf, swapInFlight } from "./close-channels.ts";

const channel = (over: Partial<Channel> = {}): Channel => ({
  channel_id: `0x${"11".repeat(32)}`,
  is_public: true,
  channel_outpoint: `0x${"22".repeat(36)}`,
  pubkey: "02d42789b34aa9d38b63ddb2332eb4e5d1d1e537538961572bf3cdf256521d2686",
  state: { state_name: "ChannelReady", state_flags: "" },
  local_balance: "0x2540be400",
  offered_tlc_balance: "0x0",
  remote_balance: "0x0",
  received_tlc_balance: "0x0",
  created_at: "0x0",
  enabled: true,
  tlc_expiry_delta: "0x0",
  tlc_fee_proportional_millionths: "0x0",
  ...over,
});

test("a held payment in either direction means a swap is running", () => {
  assert.equal(swapInFlight(channel()), false);
  assert.equal(swapInFlight(channel({ offered_tlc_balance: "0x3a3529440" })), true);
  assert.equal(swapInFlight(channel({ received_tlc_balance: "0x1f" })), true);
});

test("only a ready channel with no swap running can be closed", () => {
  assert.equal(canClose(channel()), true);
  assert.equal(canClose(undefined), false);
  assert.equal(canClose(channel({ received_tlc_balance: "0x1f" })), false);
  assert.equal(canClose(channel({ state: { state_name: "ShuttingDown", state_flags: "OUR_SHUTDOWN_SENT" } })), false);
});

test("a closing channel reads as closing until Closed, then gives its closing transaction", () => {
  assert.deepEqual(closingOf(channel()), { state: "closing" });
  assert.deepEqual(
    closingOf(channel({ state: { state_name: "ShuttingDown", state_flags: "AWAITING_PENDING_TLCS" } })),
    {
      state: "closing",
    },
  );
  const hash = `0x${"e5".repeat(32)}` as const;
  assert.deepEqual(
    closingOf(
      channel({ state: { state_name: "Closed", state_flags: "COOPERATIVE" }, shutdown_transaction_hash: hash }),
    ),
    { state: "closed", cooperative: true, txHash: hash },
  );
});

test("a force close by the maker isn't mistaken for a cooperative one", () => {
  const forced = channel({
    state: { state_name: "Closed", state_flags: "UNCOOPERATIVE_REMOTE|WAITING_ONCHAIN_SETTLEMENT" },
  });
  assert.deepEqual(closingOf(forced), { state: "closed", cooperative: false });
});

test("closing asks for a cooperative close with the saved shutdown script", async () => {
  const calls: unknown[] = [];
  const fiber = { shutdownChannel: async (params: unknown) => void calls.push(params) } as unknown as Fiber;
  await closeChannel(fiber, "0xabc");
  assert.deepEqual(calls, [{ channel_id: "0xabc", force: false }]);
});

test("an offline maker gets a retry message; other refusals keep Fiber's reason", async () => {
  assert.match(closeError("Cannot cooperatively shutdown channel 0xabc while peer is offline"), /maker is offline/);
  assert.equal(closeError("Channel not found"), "The channel didn't start closing: Channel not found");
  const fiber = {
    shutdownChannel: async () => {
      throw new Error("Cannot cooperatively shutdown channel 0xabc while peer is offline");
    },
  } as unknown as Fiber;
  await assert.rejects(closeChannel(fiber, "0xabc"), /Try again in a minute/);
});
