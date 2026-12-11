// Buying cWBTC with CKB (P1-3): get a quote, then swap, with each step shown as it happens. Shown once
// both channels are ready. The steps are in trade/trade.ts. No JoyID signature is needed: channel
// payments are signed by this page's node.
import { ccc } from "@ckb-ccc/connector-react";
import type { Channel } from "@nervosnetwork/fiber-js";
import { useEffect, useState } from "react";
import { findCkbChannel } from "../channels/ckb-channel.ts";
import { findCwbtcChannel } from "../channels/cwbtc-channel.ts";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { requestQuote, startSwap } from "./service-api.ts";
import { getQuote, runSwap } from "./trade.ts";
import { type Quote, type Step, TradeStopped } from "./trade-types.ts";

const SERVICE = { quote: requestQuote, start: startSwap };
const CHECK_MS = 10_000;
const AMOUNT = /^[0-9]+(\.[0-9]{1,8})?$/; // CKB and cWBTC both have 8 decimals
const amountOf = (units: bigint) => ccc.fixedPointToString(units);
const isReady = (channel: Channel | undefined) => channel?.state.state_name === "ChannelReady";

const STEPS: [Step, string][] = [
  ["invoiced", "Your node made an invoice for the cWBTC"],
  ["started", "The maker accepted it and sent its invoice for the CKB"],
  ["paid", "Your node checked the maker's invoice and sent the CKB"],
  ["received", "The cWBTC arrived"],
  ["completed", "The maker collected the CKB"],
];

type State =
  | { name: "form"; error?: string }
  | { name: "quoting" }
  | { name: "quoted"; quote: Quote }
  | { name: "swapping"; quote: Quote; done: Step[]; ended?: { error: string; funds?: string } | "ok" };

export function SwapPanel() {
  const [ready, setReady] = useState(false);
  const [ckb, setCkb] = useState("10");
  const [state, setState] = useState<State>({ name: "form" });

  useEffect(() => {
    let shown = true;
    const check = async () => {
      const fiber = await startNode();
      const [ckbChannel, cwbtcChannel] = await Promise.all([findCkbChannel(fiber), findCwbtcChannel(fiber)]);
      if (shown) setReady(isReady(ckbChannel) && isReady(cwbtcChannel));
    };
    check().catch(() => undefined);
    const timer = setInterval(() => check().catch(() => undefined), CHECK_MS);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, []);

  if (!ready) return null;

  const quote = () => {
    if (!AMOUNT.test(ckb.trim())) return setState({ name: "form", error: "Enter an amount of CKB, like 10 or 2.5." });
    setState({ name: "quoting" });
    (async () => {
      const fiber = await startNode();
      setState({ name: "quoted", quote: await getQuote(fiber, SERVICE, ccc.fixedPointFrom(ckb.trim())) });
    })().catch((error: unknown) => setState({ name: "form", error: `Couldn't get a quote. ${messageOf(error)}` }));
  };

  const swap = (quote: Quote) => {
    const done: Step[] = [];
    setState({ name: "swapping", quote, done });
    (async () => {
      await runSwap(await startNode(), SERVICE, quote, (step) => {
        done.push(step);
        setState({ name: "swapping", quote, done: [...done] });
      });
      setState({ name: "swapping", quote, done: [...done], ended: "ok" });
    })().catch((error: unknown) => {
      const funds = error instanceof TradeStopped ? error.funds : undefined;
      setState({ name: "swapping", quote, done: [...done], ended: { error: messageOf(error), funds } });
    });
  };

  if (state.name === "quoting") return <p>Getting a quote…</p>;
  if (state.name === "quoted") {
    const { quote: q } = state;
    return (
      <div>
        <p>
          You pay {amountOf(q.ckb)} CKB and get {amountOf(q.cwbtc)} cWBTC, at {q.ckbPerBtc} CKB per BTC. This price
          holds until {new Date(q.expiresAtMs).toLocaleTimeString()}.
        </p>
        <button type="button" onClick={() => swap(q)}>
          Swap
        </button>{" "}
        <button type="button" onClick={() => setState({ name: "form" })}>
          Change the amount
        </button>
      </div>
    );
  }
  if (state.name === "swapping") {
    const { quote: q, done, ended } = state;
    return (
      <div>
        <p>
          Swapping {amountOf(q.ckb)} CKB for {amountOf(q.cwbtc)} cWBTC. Keep this page open until it's done.
        </p>
        <ol aria-live="polite">
          {STEPS.map(([step, label]) => (
            <li key={step}>
              {done.includes(step) ? "✓" : "…"} {label}
            </li>
          ))}
        </ol>
        {ended === "ok" && <p>Swap complete.</p>}
        {ended !== undefined && ended !== "ok" && (
          <p role="alert">
            The swap stopped: {ended.error}. {ended.funds}
          </p>
        )}
        {ended !== undefined && (
          <button type="button" onClick={() => setState({ name: "form" })}>
            Another swap
          </button>
        )}
      </div>
    );
  }
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        quote();
      }}
    >
      {state.error && <p role="alert">{state.error}</p>}
      <label>
        CKB to spend on cWBTC (1 to 100){" "}
        <input inputMode="decimal" value={ckb} onChange={(event) => setCkb(event.target.value)} />
      </label>{" "}
      <button type="submit">Get a quote</button>
    </form>
  );
}
