import assert from "node:assert/strict";
import { test } from "node:test";
import type { Channel } from "../fiber/channels.ts";
import { CWBTC } from "../units/asset.ts";
import { planCwbtcChannel } from "./cwbtc-channel.ts";

const channel = (id: string, state: string, udt: boolean): Channel => ({
  channel_id: id,
  state: { state_name: state },
  funding_udt_type_script: udt ? { code_hash: CWBTC.code_hash, args: CWBTC.args } : null,
  local_balance: "0x0",
  remote_balance: "0x0",
  pending_tlcs: [],
});
const ckbReady = channel("0xckb", "ChannelReady", false);

test("no ready CKB channel: refused", () => {
  assert.equal(planCwbtcChannel([]).open, false);
  assert.equal(planCwbtcChannel([channel("0xckb", "AwaitingChannelReady", false)]).open, false);
});

test("a ready CKB channel and no cWBTC channel: open one", () => {
  assert.deepEqual(planCwbtcChannel([ckbReady]), { open: true });
});

test("a cWBTC opening the trader never accepted: drop it and open again", () => {
  assert.deepEqual(planCwbtcChannel([ckbReady, channel("0xold", "NegotiatingFunding", true)]), {
    open: true,
    drop: "0xold",
  });
});

test("a cWBTC channel that's opening or ready: refused", () => {
  assert.equal(planCwbtcChannel([ckbReady, channel("0xc", "CollaboratingFundingTx", true)]).open, false);
  assert.equal(planCwbtcChannel([ckbReady, channel("0xc", "ChannelReady", true)]).open, false);
});
