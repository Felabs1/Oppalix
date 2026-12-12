// How amounts, prices and IDs are shown at a glance. Exact amounts use ccc.fixedPointToString instead.
const UNITS = 100_000_000; // CKB and cWBTC both have 8 decimals

/** 1747396369158n -> "17,473.96". Rounded for display only. */
export const roundedAmount = (units: bigint, digits = 2): string =>
  (Number(units) / UNITS).toLocaleString("en", { maximumFractionDigits: digits });

/** 1747396369158n -> 17473.96369158, for sums and charts. */
export const amountNumber = (units: bigint): number => Number(units) / UNITS;

/** 35444284.63 -> "35,444,285". */
export const wholeNumber = (value: number): string => value.toLocaleString("en", { maximumFractionDigits: 0 });

/** 35444284.63 -> "35.4M", for chart labels. */
export const compactNumber = (value: number): string =>
  value.toLocaleString("en", { notation: "compact", maximumFractionDigits: 1 });

/** US dollars: two decimals, or up to six significant digits below a cent, like CKB's price. */
export const usd = (value: number): string =>
  value >= 0.01 || value === 0
    ? value.toLocaleString("en", { style: "currency", currency: "USD" })
    : value.toLocaleString("en", { style: "currency", currency: "USD", maximumSignificantDigits: 4 });

/** "036d23ba80…a622": enough of an ID to recognise it. Show the full one in a title or a copy. */
export const shortId = (id: string): string => `${id.slice(0, 10)}…${id.slice(-4)}`;

/** A Testnet transaction on CKB's explorer (docs.nervos.org links Testnet transactions there). */
export const explorerTx = (hash: string): string => `https://testnet.explorer.nervos.org/transaction/${hash}`;
