// A live quote for the amount typed into the trade card: CKB to spend on a buy, cWBTC on a sell (D28). It's
// asked for half a second after typing stops, and again 3 s before it expires (quotes hold 30 s, P0-6), so
// the card always shows a price the maker will honour. It stays still while a swap runs, and waits while
// the maker is away.
import { ccc } from "@ckb-ccc/connector-react";
import { useEffect, useState } from "react";
import type { Side } from "../../../swap/units/legs.ts";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { requestQuote, startSwap } from "./service-api.ts";
import { getQuote } from "./trade.ts";
import type { Quote } from "./trade-types.ts";

export const SERVICE = { quote: requestQuote, start: startSwap };
const AMOUNT = /^[0-9]+(\.[0-9]{1,8})?$/; // CKB and cWBTC both have 8 decimals
const EXAMPLE = { buy: "Enter an amount of CKB, like 10 or 2.5.", sell: "Enter an amount of cWBTC, like 0.0000005." };
const TYPING_MS = 500;
const RENEW_BEFORE_MS = 3_000;
const RETRY_MS = 10_000;

export type LiveQuote =
  | { status: "idle" }
  | { status: "asking" }
  | { status: "ready"; quote: Quote }
  | { status: "failed"; error: string };

export function useLiveQuote(side: Side, amountText: string, enabled: boolean): LiveQuote {
  const [live, setLive] = useState<LiveQuote>({ status: "idle" });

  useEffect(() => {
    if (!enabled) return;
    const text = amountText.trim();
    if (text === "") return setLive({ status: "idle" });
    if (!AMOUNT.test(text)) return setLive({ status: "failed", error: EXAMPLE[side] });
    const units = ccc.fixedPointFrom(text);
    const ask = side === "buy" ? { side, maxCkb: units } : { side, cwbtcAmount: units };
    setLive({ status: "asking" });
    let shown = true;
    let timer: ReturnType<typeof setTimeout>;
    const askIn = (delayMs: number) => {
      timer = setTimeout(async () => {
        try {
          const quote = await getQuote(await startNode(), SERVICE, ask);
          if (!shown) return;
          setLive({ status: "ready", quote });
          askIn(Math.max(0, quote.expiresAtMs - Date.now() - RENEW_BEFORE_MS));
        } catch (error) {
          if (!shown) return;
          setLive({ status: "failed", error: `Couldn't get a price. ${messageOf(error)}` });
          askIn(RETRY_MS);
        }
      }, delayMs);
    };
    askIn(TYPING_MS);
    return () => {
      shown = false;
      clearTimeout(timer);
    };
  }, [side, amountText, enabled]);

  return live;
}
