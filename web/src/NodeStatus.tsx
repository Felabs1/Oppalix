// Starts the browser's Fiber node, connects it to our maker, and shows how far it got.
import type { NodeInfoResult } from "@nervosnetwork/fiber-js";
import { useEffect, useState } from "react";
import { connectToMaker, MAKER } from "./fiber/maker.ts";
import { startNode } from "./fiber/node.ts";

type Status =
  | { stage: "starting" }
  | { stage: "connecting"; info: NodeInfoResult }
  | { stage: "connected"; info: NodeInfoResult }
  | { stage: "failed"; message: string };

export function NodeStatus() {
  const [status, setStatus] = useState<Status>({ stage: "starting" });

  useEffect(() => {
    let shown = true;
    const show = (next: Status) => shown && setStatus(next);
    let step = "Your Fiber node couldn't start";
    (async () => {
      const fiber = await startNode();
      const info = await fiber.nodeInfo();
      step = "Couldn't connect to the Oppalix maker";
      show({ stage: "connecting", info });
      await connectToMaker(fiber);
      show({ stage: "connected", info });
    })().catch((error: unknown) => {
      const reason = error instanceof Error ? error.message : String(error);
      show({ stage: "failed", message: `${step}. ${reason}` });
    });
    return () => {
      shown = false;
    };
  }, []);

  if (status.stage === "starting") return <p>Starting your Fiber node…</p>;
  if (status.stage === "failed") return <p role="alert">{status.message}</p>;
  return (
    <dl data-stage={status.stage}>
      <dt>Your Fiber node</dt>
      <dd>
        version {status.info.version}, ID <code>{status.info.pubkey}</code>
      </dd>
      <dt>Oppalix maker</dt>
      <dd>
        {status.stage === "connected" ? "connected" : "connecting…"} <code>{MAKER.pubkey}</code>
      </dd>
    </dl>
  );
}
