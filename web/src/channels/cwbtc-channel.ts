// The trader's cWBTC channel with our maker (W6, D24). The swap service has the maker open it, carrying
// a capped amount of cWBTC, and this page's node accepts it: no cWBTC of its own, only its 185 CKB
// reserve, paid from the CKB the wallet sent it (W5). The reserve goes back to the shutdown script, the
// trader's wallet, when the channel closes (S1). accept_channel:
// https://www.fiber.world/docs/api-reference/channels/channel
import type { Channel, Fiber, Script } from "@nervosnetwork/fiber-js";
import { CWBTC } from "../../../swap/units/asset.ts";
import { sameHex } from "../../../swap/units/hex.ts";
import { connectToMaker, MAKER } from "../fiber/maker.ts";
import { requestCwbtcChannel } from "../trade/service-api.ts";

const ACCEPT_WAIT_MS = 30_000;
const RETRY_MS = 1_000;

/** Whether a channel's token is Testnet cWBTC. */
export function isCwbtc(script: { code_hash: string; hash_type: string; args: string } | undefined): boolean {
  return (
    script !== undefined &&
    sameHex(script.code_hash, CWBTC.code_hash) &&
    script.hash_type === CWBTC.hash_type &&
    sameHex(script.args, CWBTC.args)
  );
}

/** The cWBTC channel with the maker, if there is one. */
export async function findCwbtcChannel(fiber: Fiber): Promise<Channel | undefined> {
  const { channels } = await fiber.listChannels({ pubkey: MAKER.pubkey });
  return channels.find((channel) => isCwbtc(channel.funding_udt_type_script));
}

type Hex = `0x${string}`;
const isHex = (text: string | undefined): text is Hex => text !== undefined && /^0x[0-9a-f]+$/i.test(text);

/** Has the maker open the channel, then accepts it, naming where the reserve goes back to. Returns its ID. */
export async function openCwbtcChannel(fiber: Fiber, shutdownScript: Script): Promise<string> {
  await connectToMaker(fiber);
  const { pubkey } = await fiber.nodeInfo();
  const { temporaryChannelId } = await requestCwbtcChannel(pubkey);
  if (!isHex(temporaryChannelId)) throw new Error("the swap service didn't return a channel ID");
  // The maker's OpenChannel message can take a moment to reach this node, so accepting is retried briefly.
  const deadline = Date.now() + ACCEPT_WAIT_MS;
  for (;;) {
    try {
      const accepted = await fiber.acceptChannel({
        temporary_channel_id: temporaryChannelId,
        funding_amount: "0x0",
        shutdown_script: shutdownScript,
      });
      return accepted.channel_id;
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_MS));
    }
  }
}
