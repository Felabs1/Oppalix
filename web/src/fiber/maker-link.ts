// Whether this page's node is connected to our maker, and reconnecting when it isn't (P1-3, D21). Cloudflare
// closes idle WebSockets and drops them when it restarts its servers, and laptops sleep. fiber-js has no
// connect or disconnect events (https://www.fiber.world/docs/build/sdk/wasm-node), so the page checks the
// node's peers every few seconds and dials the maker again, waiting longer after each failed try.
// use-maker-link.ts runs one of these for the page; this file has no browser APIs, so it's tested in Node.
import { messageOf } from "../message-of.ts";

export type LinkStatus =
  | { state: "connecting" }
  | { state: "connected" }
  | { state: "reconnecting"; attempt: number; nextTryAtMs: number; error: string };

/** What the link needs from the node: is the maker a peer, and dial it. */
export type LinkNode = { isMakerPeer(): Promise<boolean>; connect(): Promise<void> };

const CHECK_MS = 5_000;
const BACKOFF_MS = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000];

/** How long to wait after the n-th failed try in a row: 1, 2, 4, 8, 16 s, then 30 s from then on. */
export const retryDelayMs = (attempt: number): number => BACKOFF_MS[Math.min(attempt, BACKOFF_MS.length) - 1];

export class MakerLink {
  private readonly node: LinkNode;
  private readonly now: () => number;
  private status: LinkStatus = { state: "connecting" };
  private failures = 0;
  private running: Promise<void> | undefined;
  private readonly listeners = new Set<() => void>();

  constructor(node: LinkNode, now: () => number = Date.now) {
    this.node = node;
    this.now = now;
  }

  readonly getStatus = (): LinkStatus => this.status;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** One check: dials the maker if it isn't a peer. Calls made while one runs share it. */
  check(): Promise<void> {
    this.running ??= this.attempt().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  /** When to check next: every few seconds while connected, or once the wait after a failure is over. */
  nextCheckInMs(): number {
    return this.status.state === "reconnecting" ? Math.max(0, this.status.nextTryAtMs - this.now()) : CHECK_MS;
  }

  private async attempt(): Promise<void> {
    try {
      if (!(await this.node.isMakerPeer())) await this.node.connect();
      this.failures = 0;
      if (this.status.state !== "connected") this.set({ state: "connected" });
    } catch (error) {
      this.failures += 1;
      const nextTryAtMs = this.now() + retryDelayMs(this.failures);
      this.set({ state: "reconnecting", attempt: this.failures, nextTryAtMs, error: messageOf(error) });
    }
  }

  private set(status: LinkStatus): void {
    this.status = status;
    for (const listener of this.listeners) listener();
  }
}
