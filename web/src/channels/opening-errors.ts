// Plain words for why a channel opening failed (testers, 2026-12-16, PROJECT_STATE). Fiber's errors reach
// the page as `ErrorObject { code: ServerError(-32000), message: "…", data: None }`. Two are common:
// - the wallet can't fund the channel: Fiber's funding builder says "capacity not enough";
// - the request ran out of time: Fiber drops an externally funded opening that isn't signed and submitted
//   within external_funding_timeout_seconds (default 300 s, fiber.world Config Reference), and the
//   page's next call about it gets "Channel not found".
// Anything else shows Fiber's own message, without the wrapper.
import { messageOf } from "../message-of.ts";

const FIBER_WRAPPER = /^ErrorObject \{ code: [^,]+, message: "(.*)", data: [^}]*\}$/s;

export const NOT_ENOUGH_CKB =
  "Your wallet doesn't have enough free CKB to fund this channel and pay its fee. " +
  "Get free Testnet CKB at faucet.nervos.org, or put in less. Nothing left your wallet.";

export const RAN_OUT_OF_TIME =
  "The channel request ran out of time: Fiber drops a request that isn't signed within 5 minutes. " +
  "Nothing left your wallet. Open the channel again.";

/** The text to show when opening the CKB channel fails. */
export function openingErrorText(error: unknown): string {
  const raw = messageOf(error);
  if (/capacity not enough/i.test(raw)) return NOT_ENOUGH_CKB;
  if (/channel not found/i.test(raw)) return RAN_OUT_OF_TIME;
  return raw.match(FIBER_WRAPPER)?.[1] ?? raw;
}
