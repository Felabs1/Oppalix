// P0-7's held rounds: keeps a group of swaps in flight together. Each swap
// arrives once it holds its cWBTC and waits there; a swap that fails first
// leaves instead. The barrier opens when every swap has arrived or left, or
// when the time limit passes, so one stuck swap can't hold the rest forever.

export type Barrier = {
  /** Resolves when the barrier opens, to how many had arrived by then. */
  readonly opened: Promise<number>;
  /** Counts this member as arrived, then waits until the barrier opens. */
  arrive(): Promise<number>;
  /** For a swap that won't arrive, so the others don't wait for it. */
  leave(): void;
};

export function barrier(size: number, timeoutMs: number): Barrier {
  let arrived = 0;
  let left = 0;
  const { promise: opened, resolve: open } = Promise.withResolvers<number>();
  const timer = setTimeout(() => open(arrived), timeoutMs);
  const check = () => {
    if (arrived + left < size) return;
    clearTimeout(timer);
    open(arrived);
  };
  return {
    opened,
    arrive() {
      arrived += 1;
      check();
      return opened;
    },
    leave() {
      left += 1;
      check();
    },
  };
}
