// Withdrawing in a card, for the trading page: while a withdrawal is closing your channels, its progress
// takes the trade card's place there (D30). Starting a withdrawal is on your profile page (D34).
import ui from "../ui/ui.module.css";
import type { Withdraw } from "./use-withdraw.ts";
import { WithdrawSteps } from "./WithdrawSteps.tsx";
import s from "./withdraw.module.css";

export function WithdrawCard({ withdraw }: { withdraw: Withdraw }) {
  return (
    <section className={ui.card} aria-labelledby="withdraw-title">
      <h2 id="withdraw-title" className={s.label}>
        Withdraw
      </h2>
      <WithdrawSteps withdraw={withdraw} />
    </section>
  );
}
