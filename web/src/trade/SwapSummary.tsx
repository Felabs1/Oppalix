// The box under the Buy or Sell button: the quote's terms before a swap, then each step of the swap as it
// happens, then how it ended.
import { ccc } from "@ckb-ccc/connector-react";
import { SPREAD_BPS } from "../../../swap/pricing/quote.ts";
import { legs, type Side } from "../../../swap/units/legs.ts";
import { wholeNumber } from "../format.ts";
import s from "./summary.module.css";
import t from "./trade.module.css";
import type { Step } from "./trade-types.ts";
import type { LiveQuote } from "./use-live-quote.ts";
import type { SwapRun } from "./use-swap.ts";

function steps(side: Side): [Step, string][] {
  const { traderPays: pays, traderGets: gets } = legs(side);
  return [
    ["invoiced", `Your node made an invoice for the ${gets}`],
    ["started", `The maker accepted it and sent its invoice for the ${pays}`],
    ["paid", `Your node checked the maker's invoice and sent the ${pays}`],
    ["received", `The ${gets} arrived`],
    ["completed", `The maker collected the ${pays}`],
  ];
}

export function SwapSummary({ live, run, onAgain }: { live: LiveQuote; run?: SwapRun; onAgain: () => void }) {
  if (run) {
    return (
      <div className={s.summary}>
        <ol className={s.progress} aria-live="polite">
          {steps(run.quote.side).map(([step, label]) => (
            <li key={step} data-done={run.done.includes(step) || undefined}>
              {label}
            </li>
          ))}
        </ol>
        {run.ended === undefined && <p className={t.note}>Keep this page open until the swap is done.</p>}
        {run.ended === "ok" && <p className={s.total}>Swap complete.</p>}
        {run.ended !== undefined && run.ended !== "ok" && (
          <p role="alert">
            The swap stopped: {run.ended.error}. {run.ended.funds}
          </p>
        )}
        {run.ended !== undefined && (
          <button type="button" data-quiet onClick={onAgain}>
            {run.quote.side === "buy" ? "Buy again" : "Sell again"}
          </button>
        )}
      </div>
    );
  }
  if (live.status !== "ready") return null;
  const { quote } = live;
  const gets = legs(quote.side).traderGets;
  return (
    <dl className={s.summary}>
      <Row label="Rate" value={`1 BTC = ${wholeNumber(Number(quote.ckbPerBtc))} CKB`} />
      <Row label="Maker's spread" value={`${Number(SPREAD_BPS) / 100}%`} />
      <Row label="Price holds until" value={new Date(quote.expiresAtMs).toLocaleTimeString()} />
      <div className={s.rule} />
      <div className={`${s.row} ${s.total}`}>
        <dt>You will receive</dt>
        <dd>
          {ccc.fixedPointToString(gets === "CKB" ? quote.ckb : quote.cwbtc)} {gets}
        </dd>
      </div>
    </dl>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className={s.row}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
