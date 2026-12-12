// The setup checklist: four steps in order, each opened once the one before is done. Starting the node
// and connecting to the maker need nothing from the trader, so they're in the header instead. Once every
// step is done, the list folds into one line and the swap leads the page (App.tsx).
import { ccc } from "@ckb-ccc/connector-react";
import type { ReactNode } from "react";
import { isReady, useChannels } from "../channels/use-channels.ts";
import { topUpAmount } from "../wallet/top-up.ts";
import { CkbChannelPanel } from "./CkbChannelPanel.tsx";
import { CwbtcChannelPanel } from "./CwbtcChannelPanel.tsx";
import { NodeTopUp } from "./NodeTopUp.tsx";
import s from "./setup.module.css";
import { useNodeCkb } from "./use-node-ckb.ts";

type SetupStep = { title: string; done: boolean; body: ReactNode };

export function SetupSteps() {
  const { open } = ccc.useCcc();
  const signer = ccc.useSigner();
  const channels = useChannels();
  const nodeCkb = useNodeCkb(signer);
  const { ckb, cwbtc } = channels.status === "read" ? channels : {};
  const nodeFunded = nodeCkb !== undefined && "balance" in nodeCkb && topUpAmount(nodeCkb.balance) === 0n;

  const steps: SetupStep[] = [
    {
      title: "Connect your wallet",
      done: signer !== undefined,
      body: (
        <>
          <p>Your JoyID wallet funds your CKB channel. Your keys stay in JoyID.</p>
          <button type="button" onClick={open}>
            Connect JoyID
          </button>
        </>
      ),
    },
    { title: "Open your CKB channel", done: isReady(ckb), body: <CkbChannelPanel /> },
    {
      title: "Give your node CKB for its reserve",
      done: cwbtc !== undefined || nodeFunded,
      body: <NodeTopUp node={nodeCkb} />,
    },
    { title: "Open your cWBTC channel", done: isReady(cwbtc), body: <CwbtcChannelPanel /> },
  ];
  const current = steps.findIndex((step) => !step.done);

  const list = (
    <ol className={s.steps}>
      {steps.map((step, index) => (
        <li
          key={step.title}
          className={s.step}
          data-state={step.done ? "done" : index === current ? "current" : "later"}
          aria-current={index === current ? "step" : undefined}
        >
          <span className={s.marker} aria-hidden="true">
            {step.done ? "✓" : index + 1}
          </span>
          <div className={s.content}>
            <h3 className={s.stepTitle}>
              {step.title}
              {step.done && <span className="visually-hidden"> (done)</span>}
            </h3>
            {index === current && <div className={s.body}>{step.body}</div>}
          </div>
        </li>
      ))}
    </ol>
  );

  if (current === -1) {
    return (
      <details className={s.folded}>
        <summary>Setup done: wallet, CKB channel, node CKB and cWBTC channel</summary>
        {list}
      </details>
    );
  }
  return (
    <section aria-labelledby="setup-title" className={s.section}>
      <h2 id="setup-title" className={s.title}>
        Get ready to swap
      </h2>
      {list}
    </section>
  );
}
