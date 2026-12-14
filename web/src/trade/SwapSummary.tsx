// The box under the Buy or Sell button: the quote's terms before a swap. The swap itself shows in a modal
// (../swap-dialog/SwapDialog.tsx).
import { ccc } from "@ckb-ccc/connector-react";
import { SPREAD_BPS } from "../../../swap/pricing/quote.ts";
import { legs } from "../../../swap/units/legs.ts";
import { wholeNumber } from "../format.ts";
import s from "./summary.module.css";
import type { LiveQuote } from "./use-live-quote.ts";

export function SwapSummary({ live }: { live: LiveQuote }) {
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
