// Runs one swap at the quoted price (trade.ts) and reports each step as it happens. No JoyID signature is
// needed: channel payments are signed by this page's node. Channels are read again when it ends, so the
// balances show the swap.
import { useState } from "react";
import { refreshChannels } from "../channels/use-channels.ts";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { runSwap } from "./trade.ts";
import { type Quote, type Step, TradeStopped } from "./trade-types.ts";
import { SERVICE } from "./use-live-quote.ts";

export type SwapRun = { quote: Quote; done: Step[]; ended?: "ok" | { error: string; funds?: string } };

export function useSwap(): { run: SwapRun | undefined; start: (quote: Quote) => void; clear: () => void } {
  const [run, setRun] = useState<SwapRun>();

  const start = (quote: Quote) => {
    const done: Step[] = [];
    const show = (ended?: SwapRun["ended"]) => setRun({ quote, done: [...done], ended });
    show();
    startNode()
      .then((fiber) =>
        runSwap(fiber, SERVICE, quote, (step) => {
          done.push(step);
          show();
        }),
      )
      .then(() => show("ok"))
      .catch((error: unknown) =>
        show({ error: messageOf(error), funds: error instanceof TradeStopped ? error.funds : undefined }),
      )
      .finally(() => refreshChannels());
  };

  return { run, start, clear: () => setRun(undefined) };
}
