// Your node's own CKB: its address and balance, read every 10 s so a confirmed top-up shows without a
// reload (W5). The setup steps read it once, to know whether step 3 is done, and pass it to the top-up.
import { ccc } from "@ckb-ccc/connector-react";
import { useEffect, useState } from "react";
import { startNode } from "../fiber/node.ts";
import { messageOf } from "../message-of.ts";
import { nodeLock } from "../wallet/node-top-up.ts";

export type NodeCkb = { address: string; lock: ccc.Script; balance: bigint } | { error: string };

const CHECK_MS = 10_000;

export function useNodeCkb(signer: ccc.Signer | undefined): NodeCkb | undefined {
  const [node, setNode] = useState<NodeCkb>();

  useEffect(() => {
    if (!signer) return;
    let shown = true;
    const read = async () => {
      const lock = await nodeLock(await startNode());
      const balance = await signer.client.getBalance([lock]);
      const address = ccc.Address.fromScript(lock, signer.client).toString();
      if (shown) setNode({ address, lock, balance });
    };
    const check = () => read().catch((error: unknown) => shown && setNode({ error: messageOf(error) }));
    check();
    const timer = setInterval(check, CHECK_MS);
    return () => {
      shown = false;
      clearInterval(timer);
    };
  }, [signer]);

  return node;
}
