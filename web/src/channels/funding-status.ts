// Asks CKB for a funding transaction's status, including "rejected" and why (W4, 2026-12-11).
// CCC's client.getTransaction can't report a rejection: CKB sends the transaction body only when the
// status is pending, proposed or committed, and CCC 2.3.1 returns undefined without a body
// (src/client/jsonRpc/transformers.ts, transactionResponseTo). So this calls get_transaction directly,
// with verbosity 1: status only. https://github.com/nervosnetwork/ckb/blob/develop/rpc/README.md#method-get_transaction
const STATUSES = ["pending", "proposed", "committed", "unknown", "rejected"] as const;

export type TxStatus = { status: (typeof STATUSES)[number]; reason?: string };

// A CKB node only remembers the transactions it rejected itself, so ask the node the browser's Fiber
// node sends to: the rpc_url in public/fiber-testnet.yml.
const FIBER_CKB_RPC = "https://testnet.ckbapp.dev/";

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

/** Reads a get_transaction JSON-RPC response body. Throws on an RPC error or an unexpected shape. */
export function parseTxStatus(body: unknown): TxStatus {
  if (!isRecord(body)) throw new Error("CKB sent an unexpected response");
  if (isRecord(body.error)) throw new Error(`CKB returned an error: ${String(body.error.message)}`);
  // Older CKB versions answer null for a transaction they don't know.
  if (body.result === null) return { status: "unknown" };
  const txStatus = isRecord(body.result) ? body.result.tx_status : undefined;
  const status = STATUSES.find((name) => isRecord(txStatus) && txStatus.status === name);
  if (!isRecord(txStatus) || !status) throw new Error("CKB sent an unexpected transaction status");
  return typeof txStatus.reason === "string" ? { status, reason: txStatus.reason } : { status };
}

export async function fundingTxStatus(txHash: string): Promise<TxStatus> {
  const response = await fetch(FIBER_CKB_RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id: 1, jsonrpc: "2.0", method: "get_transaction", params: [txHash, "0x1"] }),
  });
  if (!response.ok) throw new Error(`CKB answered HTTP ${response.status}`);
  return parseTxStatus(await response.json());
}
