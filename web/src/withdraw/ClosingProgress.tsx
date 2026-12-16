// Each channel's close, from asking the maker to CKB confirming the closing transaction (D30).
import { explorerTx, shortId } from "../format.ts";
import { CoinBadge } from "../ui/CoinBadge.tsx";
import { Waiting } from "../ui/Waiting.tsx";
import type { Progress, Withdraw } from "./use-withdraw.ts";
import s from "./withdraw.module.css";

function stepText(row: Progress): string {
  if (row.closing.state === "closing") return "closing, waiting for the maker to agree";
  // Test B (2026-12-12): after a force close, your share goes through your node, not straight to your wallet.
  if (!row.closing.cooperative) {
    return "the maker closed it by force. After the channel's delay (about 4 hours) your node claims your share to its own key; then send it on from Your node's CKB";
  }
  return row.committed ? "back in your wallet" : "closed, waiting for CKB to confirm it";
}

export function ClosingProgress({ withdraw }: { withdraw: Withdraw }) {
  if (withdraw.progress.length === 0) return <Waiting>Asking the maker to close your channels…</Waiting>;
  return (
    <>
      <ul className={s.list}>
        {withdraw.progress.map((row) => (
          <li key={row.id}>
            <CoinBadge coin={row.coin} size="sm" />
            <span className={s.what}>
              {row.coin} channel: {stepText(row)}
              {row.closing.state === "closed" && row.closing.txHash && (
                <>
                  {" "}
                  <a href={explorerTx(row.closing.txHash)} target="_blank" rel="noreferrer">
                    {shortId(row.closing.txHash)}
                  </a>
                </>
              )}
            </span>
          </li>
        ))}
      </ul>
      <Waiting className={s.note} active={!withdraw.done}>
        {withdraw.done
          ? "Done. To trade again, open new channels in the setup steps."
          : "Your balances update once CKB confirms each closing transaction, usually within a few minutes."}
      </Waiting>
    </>
  );
}
