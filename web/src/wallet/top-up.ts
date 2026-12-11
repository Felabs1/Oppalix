// How much CKB the browser node needs of its own before it can accept the maker's cWBTC channel (D24, W5).
// Accepting takes the node's reserve from its own key: 185 CKB per side for Testnet cWBTC, and more for a
// longer shutdown script (https://www.fiber.world/docs/quick-start/transfer-stablecoin). Our shutdown
// script is the JoyID lock, whose args are 22 bytes, 2 more than a standard lock's. The cell the node
// spends must also leave change of at least 61 CKB, CKB's smallest cell
// (https://docs.nervos.org/docs/tech-explanation/capacity). 260 CKB covers both with some margin.
const CKB = 100_000_000n;
export const NODE_CKB_TARGET = 260n * CKB;
const MIN_CELL = 61n * CKB;

/** Shannons to send so the node holds NODE_CKB_TARGET, or 0n if it does. A new cell needs at least 61 CKB. */
export function topUpAmount(nodeBalance: bigint): bigint {
  if (nodeBalance >= NODE_CKB_TARGET) return 0n;
  const missing = NODE_CKB_TARGET - nodeBalance;
  return missing > MIN_CELL ? missing : MIN_CELL;
}
