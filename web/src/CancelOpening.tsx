// The "Cancel this opening" button, shown when CKB rejected a channel's funding transaction.
// Two clicks, like opening: one builds the transaction and shows what it does, one signs it in JoyID
// (browsers only allow JoyID's popup right after a click). See wallet/cancel-funding.ts.
import { ccc } from "@ckb-ccc/connector-react";
import { useState } from "react";
import { buildCancelTx, type CancelTx, sendCancelTx } from "./wallet/cancel-funding.ts";

type Step =
  | { name: "idle" }
  | { name: "busy"; doing: string }
  | { name: "review"; cancel: CancelTx }
  | { name: "sent"; txHash: string }
  | { name: "failed"; message: string };

const ckbOf = (shannons: bigint) => ccc.fixedPointToString(shannons);
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

export function CancelOpening() {
  const signer = ccc.useSigner();
  const [step, setStep] = useState<Step>({ name: "idle" });
  if (!signer) return null;

  const run = (doing: string, action: () => Promise<Step>) => {
    setStep({ name: "busy", doing });
    action()
      .then(setStep)
      .catch((error: unknown) => setStep({ name: "failed", message: messageOf(error) }));
  };
  const build = () =>
    run("Building the cancel transaction…", async () => ({ name: "review", cancel: await buildCancelTx(signer) }));

  if (step.name === "busy") return <p>{step.doing}</p>;
  if (step.name === "review") {
    const { cancel } = step;
    return (
      <div>
        <p>
          This moves all your plain CKB ({cancel.inputs} cells) back to your own address: you keep {ckbOf(cancel.ckb)}{" "}
          CKB and pay a {ckbOf(cancel.fee)} CKB network fee. Once CKB confirms it, your Fiber node closes the stuck
          opening and you can open a new channel.
        </p>
        <button
          type="button"
          onClick={() =>
            run("Waiting for your signature in JoyID…", async () => ({
              name: "sent",
              txHash: await sendCancelTx(signer, cancel),
            }))
          }
        >
          Sign with JoyID
        </button>
      </div>
    );
  }
  if (step.name === "sent") {
    return (
      <p>
        Sent <code>{step.txHash}</code>. The opening closes once CKB confirms it, usually within a few minutes. Keep
        this page open until then.
      </p>
    );
  }
  return (
    <div>
      {step.name === "failed" && <p role="alert">Couldn't cancel the opening. {step.message}</p>}
      <p>This opening can't complete. Cancelling it moves your CKB back to your own address.</p>
      <button type="button" onClick={build}>
        Cancel this opening
      </button>
    </div>
  );
}
