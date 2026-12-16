// The foot of the page: this page's own Fiber node, which everything else runs through. It starts here
// so a node that can't start says so even before the trader does anything.
import type { NodeInfoResult } from "@nervosnetwork/fiber-js";
import { useEffect, useState } from "react";
import { startNode } from "../fiber/node.ts";
import { shortId } from "../format.ts";
import { messageOf } from "../message-of.ts";
import { Waiting } from "../ui/Waiting.tsx";
import s from "./page.module.css";

type Node = { info: NodeInfoResult } | { error: string };

export function NodeFooter() {
  const [node, setNode] = useState<Node>();

  useEffect(() => {
    let shown = true;
    (async () => {
      const info = await (await startNode()).nodeInfo();
      if (shown) setNode({ info });
    })().catch((error: unknown) => {
      if (shown) setNode({ error: messageOf(error) });
    });
    return () => {
      shown = false;
    };
  }, []);

  return (
    <footer className={s.footer}>
      {node === undefined && <Waiting>Starting your Fiber node…</Waiting>}
      {node && "error" in node && <p role="alert">Your Fiber node couldn't start. {node.error}</p>}
      {node && "info" in node && (
        <p>
          Your Fiber node <code title={node.info.pubkey}>{shortId(node.info.pubkey)}</code>, version {node.info.version}
          . It runs in this page and signs your channel payments.
        </p>
      )}
    </footer>
  );
}
