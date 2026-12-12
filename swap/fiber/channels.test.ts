// Tests for the maker's check that both channels can carry a swap (D28).

import assert from "node:assert/strict";
import { test } from "node:test";
import { legs } from "../units/legs.ts";
import { type Channel, cannotCarry } from "./channels.ts";

/** A ready channel as the maker sees it: its own side is local, the trader's remote. */
const side = (maker: bigint, trader: bigint): Channel => ({
  channel_id: "0x01",
  state: { state_name: "ChannelReady" },
  funding_udt_type_script: null,
  local_balance: `0x${maker.toString(16)}`,
  remote_balance: `0x${trader.toString(16)}`,
  pending_tlcs: [],
});

// Felix's channels on 2026-12-12: the maker held 68.68322191 CKB and 0.00099808 cWBTC; Felix 192 cWBTC units.
const channels = { ckb: side(6_868_322_191n, 3_131_677_809n), cwbtc: side(99_808n, 192n) };

test("a buy needs the trader's CKB and the maker's cWBTC", () => {
  assert.equal(cannotCarry(channels, legs("buy"), { ckbAmount: 1_000_000_000n, cwbtcAmount: 28n }), undefined);
  assert.match(
    cannotCarry(channels, legs("buy"), { ckbAmount: 4_000_000_000n, cwbtcAmount: 112n }) ?? "",
    /trader's CKB channel can't cover this/,
  );
});

test("a sell needs the trader's cWBTC and the maker's CKB, and says how much CKB the maker holds", () => {
  assert.equal(cannotCarry(channels, legs("sell"), { ckbAmount: 6_769_000_000n, cwbtcAmount: 192n }), undefined);
  assert.match(
    cannotCarry(channels, legs("sell"), { ckbAmount: 100n, cwbtcAmount: 193n }) ?? "",
    /trader's cWBTC channel can't cover this/,
  );
  assert.equal(
    cannotCarry(channels, legs("sell"), { ckbAmount: 6_900_000_000n, cwbtcAmount: 190n }),
    "the maker holds only 68.68322191 CKB on its side of this channel",
  );
});

test("without both ready channels there's nothing to carry the swap", () => {
  assert.match(cannotCarry({ ckb: channels.ckb }, legs("sell"), { ckbAmount: 1n, cwbtcAmount: 1n }) ?? "", /no ready/);
});
