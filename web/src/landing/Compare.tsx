// Speed or safety (D38), from Felix's pitch deck: what a trader gets from a centralized exchange, an on-chain
// exchange and Oppalix. A tick or a cross marks most answers; the words say the same for screen readers.
import s from "./sections.module.css";

type Answer = { text: string; good?: boolean }; // no tick or cross when it's neither
type Option = { name: string; speed: Answer; funds: Answer; fee: Answer; ours?: true };

const OPTIONS: Option[] = [
  {
    name: "Centralized exchange",
    speed: { text: "Under a second", good: true },
    funds: { text: "The exchange holds them", good: false },
    fee: { text: "A trading fee" },
  },
  {
    name: "On-chain exchange",
    speed: { text: "Waits for a block", good: false },
    funds: { text: "You hold them", good: true },
    fee: { text: "A network fee on every trade", good: false },
  },
  {
    name: "Oppalix",
    speed: { text: "About 2 seconds", good: true },
    funds: { text: "You hold them, in your own channel", good: true },
    fee: { text: "No network fee, just the maker's 1% spread", good: true },
    ours: true,
  },
];

const ROWS = [
  ["speed", "A trade takes"],
  ["funds", "Your funds"],
  ["fee", "Each trade costs"],
] as const;

export function Compare() {
  return (
    <section className={s.compare} aria-labelledby="compare-title">
      <h2 id="compare-title" className={s.heading}>
        Exchanges make you pick speed or safety. Oppalix gives you both.
      </h2>
      <div className={s.options}>
        {OPTIONS.map((option) => (
          <div key={option.name} className={s.option} data-ours={option.ours}>
            <h3>{option.name}</h3>
            <dl>
              {ROWS.map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd data-good={option[key].good}>{option[key].text}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
