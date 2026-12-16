// Your node's own CKB, and any cWBTC, back to your JoyID wallet (D30). Shown once no channel is open, so
// nothing the node is using gets moved. The node's key signs, not JoyID, so there's no popup; the amounts
// shown are the built transaction's own, and the button sends exactly that. See sweep-node.ts.
import { ccc } from "@ckb-ccc/connector-react";
import { useEffect, useState } from "react";
import { fundingTxStatus as txStatus } from "../channels/funding-status.ts";
import { nodeCkbKey, startNode } from "../fiber/node.ts";
import { explorerTx, shortId } from "../format.ts";
import { messageOf } from "../message-of.ts";
import ui from "../ui/ui.module.css";
import { Waiting } from "../ui/Waiting.tsx";
import { nodeLock } from "../wallet/node-top-up.ts";
import { nodeSweep, type Sweep, sendSweep } from "./sweep-node.ts";
import s from "./withdraw.module.css";

type Step =
  | { name: "checking" }
  | { name: "empty" }
  | { name: "ready"; signer: ccc.Signer; sweep: Sweep }
  | { name: "sending" }
  | { name: "sent"; txHash: string; committed: boolean }
  | { name: "failed"; message: string };

const CHECK_MS = 5_000;
const ckbOf = (shannons: bigint) => ccc.fixedPointToString(shannons);

export function NodeSweep() {
  const wallet = ccc.useSigner();
  const [step, setStep] = useState<Step>({ name: "checking" });

  useEffect(() => {
    if (!wallet) return;
    let shown = true;
    (async () => {
      const lock = await nodeLock(await startNode());
      const { script: to } = await wallet.getRecommendedAddressObj();
      const { signer, sweep } = await nodeSweep(wallet.client, await nodeCkbKey(), lock, to);
      if (shown) setStep(sweep ? { name: "ready", signer, sweep } : { name: "empty" });
    })().catch(
      (error: unknown) => shown && setStep({ name: "failed", message: `Nothing was sent: ${messageOf(error)}` }),
    );
    return () => {
      shown = false;
    };
  }, [wallet]);

  const sentHash = step.name === "sent" && !step.committed ? step.txHash : undefined;
  useEffect(() => {
    if (!sentHash) return;
    const timer = setInterval(() => {
      txStatus(sentHash)
        .then(({ status }) => status === "committed" && setStep({ name: "sent", txHash: sentHash, committed: true }))
        .catch(() => undefined); // a failed check is retried on the next tick
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, [sentHash]);

  if (!wallet || step.name === "checking" || step.name === "empty") return null;
  const send = (signer: ccc.Signer, sweep: Sweep) => {
    setStep({ name: "sending" });
    sendSweep(signer, sweep)
      .then((txHash) => setStep({ name: "sent", txHash, committed: false }))
      .catch((error: unknown) => setStep({ name: "failed", message: `Couldn't send it: ${messageOf(error)}` }));
  };

  return (
    <section className={ui.card} aria-labelledby="node-sweep-title">
      <h2 id="node-sweep-title" className={s.label}>
        Your node's CKB
      </h2>
      {step.name === "ready" && (
        <>
          <p>
            Your node still holds {ckbOf(step.sweep.ckb + step.sweep.fee)} CKB
            {step.sweep.cwbtc > 0n && ` and ${ckbOf(step.sweep.cwbtc)} cWBTC`}. Send it to your JoyID wallet: you get{" "}
            {ckbOf(step.sweep.ckb)} CKB after a {ckbOf(step.sweep.fee)} CKB network fee.
          </p>
          <button type="button" onClick={() => send(step.signer, step.sweep)}>
            Send to my wallet
          </button>
        </>
      )}
      {step.name === "sending" && <Waiting>Sending…</Waiting>}
      {step.name === "sent" && (
        <Waiting active={!step.committed}>
          Sent in{" "}
          <a href={explorerTx(step.txHash)} target="_blank" rel="noreferrer">
            {shortId(step.txHash)}
          </a>
          . {step.committed ? "It's in your wallet." : "Waiting for CKB to confirm it, usually under a minute."}
        </Waiting>
      )}
      {step.name === "failed" && <p role="alert">{step.message}</p>}
    </section>
  );
}
