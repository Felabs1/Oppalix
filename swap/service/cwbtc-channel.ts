// Opens a browser trader's cWBTC channel (P1-3 W6, D24). Once the trader's CKB channel with the maker
// is ready, the maker opens a private channel carrying a capped amount of cWBTC to the trader's node, and
// the trader's browser accepts it with the temporary channel ID this returns. Each side puts in a 185 CKB
// reserve (https://www.fiber.world/docs/quick-start/transfer-stablecoin). open_channel and abandon_channel:
// https://www.fiber.world/docs/api-reference/channels/channel
import { type Channel, isCwbtcChannel, listChannels } from "../fiber/channels.ts";
import { maker } from "../fiber/fiber.ts";
import { RpcError } from "../fiber/rpc.ts";
import { CWBTC, UNIT } from "../units/asset.ts";
import { ServiceError } from "./service.ts";

/** cWBTC the maker puts in each trader's channel: far more than a trader's CKB channel can buy. */
export const CWBTC_CHANNEL_CAP = UNIT / 1000n;

// An opening the trader hasn't accepted yet. If its browser reloaded before accepting, the request is gone
// from the browser, but the maker would keep waiting for up to a day, so it's dropped and opened again.
const NOT_ACCEPTED = "NegotiatingFunding";

export type Plan = { open: true; drop?: string } | { open: false; reason: string };

/** What to do for a trader with these channels with the maker. */
export function planCwbtcChannel(channels: Channel[]): Plan {
  const ckbReady = channels.some((c) => c.funding_udt_type_script === null && c.state.state_name === "ChannelReady");
  if (!ckbReady) return { open: false, reason: "open a CKB channel with the maker first, and wait until it's ready" };
  const cwbtc = channels.filter(isCwbtcChannel);
  if (cwbtc.length === 0) return { open: true };
  if (cwbtc.length === 1 && cwbtc[0].state.state_name === NOT_ACCEPTED)
    return { open: true, drop: cwbtc[0].channel_id };
  return { open: false, reason: "you already have a cWBTC channel with the maker, or one is opening" };
}

/** Opens the channel and returns its temporary ID for the trader to accept. */
export async function openCwbtcChannel(traderPubkey: string): Promise<{ temporaryChannelId: string; cwbtc: bigint }> {
  const plan = planCwbtcChannel(await listChannels(maker, traderPubkey));
  if (!plan.open) throw new ServiceError("conflict", plan.reason);
  try {
    // Before the trader accepts, nothing is funded yet, so abandoning is safe.
    if (plan.drop) await maker.call("abandon_channel", { channel_id: plan.drop });
    const { temporary_channel_id } = await maker.call<{ temporary_channel_id: string }>("open_channel", {
      pubkey: traderPubkey,
      funding_amount: `0x${CWBTC_CHANNEL_CAP.toString(16)}`,
      funding_udt_type_script: CWBTC,
      public: false,
    });
    return { temporaryChannelId: temporary_channel_id, cwbtc: CWBTC_CHANNEL_CAP };
  } catch (err) {
    if (err instanceof RpcError)
      throw new ServiceError("unavailable", `the maker couldn't open the channel: ${err.message}`);
    throw err;
  }
}
