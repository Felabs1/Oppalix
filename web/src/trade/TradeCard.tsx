// The trade card (P1-3, D28): Buy spends CKB on cWBTC, Sell turns cWBTC back into CKB. Type what you pay,
// and what you'd get shows from a live quote; the button swaps at that quote, and the swap shows in a
// modal. The balances are what you and the maker hold in your channels. App.tsx shows this once setup is done.
import { ccc } from "@ckb-ccc/connector-react";
import { type ReactNode, useState } from "react";
import { MAX_SWAP_CKB, MIN_SWAP_CKB } from "../../../swap/pricing/quote.ts";
import { legs, type Side } from "../../../swap/units/legs.ts";
import { useChannels } from "../channels/use-channels.ts";
import { useMakerLink } from "../fiber/use-maker-link.ts";
import { SwapDialog } from "../swap-dialog/SwapDialog.tsx";
import { type Coin, CoinBadge } from "../ui/CoinBadge.tsx";
import { ArrowRightIcon } from "../ui/icons.tsx";
import { Spinner } from "../ui/Waiting.tsx";
import { SwapSummary } from "./SwapSummary.tsx";
import s from "./trade.module.css";
import type { Quote } from "./trade-types.ts";
import { useLiveQuote } from "./use-live-quote.ts";
import { useSwap } from "./use-swap.ts";

const SIDES: Side[] = ["buy", "sell"];
const SIDE_NAME: Record<Side, string> = { buy: "Buy", sell: "Sell" };
const SHARES = [25, 50, 75, 100];
const CENT = 1_000_000n; // 0.01 CKB: a buy's shares round down to it
const show = (units: bigint) => ccc.fixedPointToString(units);
const amountIn = (coin: Coin, quote: Quote) => (coin === "CKB" ? quote.ckb : quote.cwbtc);

export function TradeCard() {
  const channels = useChannels();
  const connected = useMakerLink().state === "connected";
  const [side, setSide] = useState<Side>("buy");
  const [typed, setTyped] = useState<Record<Side, string>>({ buy: "10", sell: "" });
  const { run, start, clear } = useSwap();
  const live = useLiveQuote(side, typed[side], connected && run === undefined);
  const read = channels.status === "read" ? channels : undefined;
  // Seen from this page's node, our side of a channel is the local one and the maker's the remote one.
  const mine = { CKB: BigInt(read?.ckb?.local_balance ?? 0), cWBTC: BigInt(read?.cwbtc?.local_balance ?? 0) };
  const makerCkb = BigInt(read?.ckb?.remote_balance ?? 0);
  const { traderPays: pays, traderGets: gets } = legs(side);
  // A buy spends at most the quote limit (MAX_SWAP_CKB), in whole cents; a sell offers whole cWBTC units.
  const most = side === "buy" && mine.CKB > MAX_SWAP_CKB ? MAX_SWAP_CKB : mine[pays];
  const shareOf = (pct: number) => {
    const share = (most * BigInt(pct)) / 100n;
    return side === "buy" ? (share / CENT) * CENT : share;
  };
  const smallest = side === "buy" ? MIN_SWAP_CKB : 1n;

  const quote = run?.quote ?? (live.status === "ready" ? live.quote : undefined);
  const busy = run !== undefined && run.ended === undefined;
  const canSwap = connected && !run && live.status === "ready";

  return (
    <section id="trade" className={s.card} aria-labelledby="trade-title">
      <h2 id="trade-title" className="visually-hidden">
        Buy or sell cWBTC
      </h2>
      <div className={s.tabs}>
        {SIDES.map((each) => (
          <button
            key={each}
            type="button"
            aria-pressed={side === each}
            disabled={run !== undefined}
            onClick={() => setSide(each)}
          >
            {SIDE_NAME[each]}
          </button>
        ))}
      </div>
      <div className={s.boxes}>
        <Box
          coin={gets}
          heading="You get"
          balanceLabel={side === "buy" ? "In your channel" : "The maker can pay"}
          balance={show(side === "buy" ? mine.cWBTC : makerCkb)}
        >
          <output className={s.amount} aria-live="polite">
            {quote ? show(amountIn(gets, quote)) : live.status === "asking" ? "…" : "0"}
          </output>
        </Box>
        <Box
          coin={pays}
          heading={side === "buy" ? "You spend" : "You sell"}
          balanceLabel={side === "buy" ? "You can spend" : "You can sell"}
          balance={show(mine[pays])}
        >
          <input
            className={s.amount}
            inputMode="decimal"
            placeholder="0"
            aria-label={side === "buy" ? "CKB to spend" : "cWBTC to sell"}
            value={run ? show(amountIn(pays, run.quote)) : typed[side]}
            disabled={run !== undefined}
            onChange={(event) => setTyped({ ...typed, [side]: event.target.value })}
          />
        </Box>
      </div>
      <div className={s.shares}>
        {SHARES.map((pct) => {
          const value = show(shareOf(pct));
          return (
            <button
              key={pct}
              type="button"
              data-quiet
              aria-pressed={typed[side].trim() === value}
              disabled={run !== undefined || shareOf(pct) < smallest}
              onClick={() => setTyped({ ...typed, [side]: value })}
            >
              {pct === 100 ? "Max" : `${pct}%`}
            </button>
          );
        })}
      </div>
      {live.status === "failed" && !run && <p role="alert">{live.error}</p>}
      {!connected && !run && (
        <p className={s.note}>The maker isn't connected. Prices and swaps wait until it's back.</p>
      )}
      <button type="button" className={s.swap} disabled={!canSwap} onClick={() => quote && start(quote)}>
        {busy && <Spinner />}
        {busy ? "Swapping…" : `${SIDE_NAME[side]} cWBTC`}
        {!busy && <ArrowRightIcon />}
      </button>
      {!run && <SwapSummary live={live} />}
      {run && <SwapDialog run={run} onDone={clear} />}
    </section>
  );
}

function Box(props: { coin: Coin; heading: string; balanceLabel: string; balance: string; children: ReactNode }) {
  return (
    <div className={s.box}>
      <div className={s.boxHead}>
        <span className={s.coin}>
          <CoinBadge coin={props.coin} size="md" />
          {props.coin}
        </span>
        <span className={s.heading}>{props.heading}</span>
      </div>
      <div className={s.boxBody}>
        {props.children}
        <span className={s.balance}>
          <span>{props.balanceLabel}</span>
          <strong>{props.balance}</strong>
        </span>
      </div>
    </div>
  );
}
