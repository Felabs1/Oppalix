// A small JSON-RPC client for a Fiber node (fnn v0.10.1).
// Method names and params follow https://www.fiber.world/docs/api-reference
// It uses Node's built-in fetch, so there are no runtime dependencies.

/** An error the node returned, or a response we couldn't use. */
export class RpcError extends Error {
  readonly method: string;
  readonly code: number | undefined;
  readonly data: unknown;

  constructor(method: string, message: string, code?: number, data?: unknown) {
    super(`${method}: ${message}`);
    this.name = "RpcError";
    this.method = method;
    this.code = code;
    this.data = data;
  }
}

/** One Fiber node's JSON-RPC endpoint, e.g. http://127.0.0.1:8227 */
export class FiberNode {
  readonly name: string;
  readonly url: string;
  private nextId = 1;

  constructor(name: string, url: string) {
    this.name = name;
    this.url = url;
  }

  /**
   * Calls one RPC method. Fiber methods take a single params object, sent as
   * [params]; methods without params (such as node_info) take [].
   *
   * Throws on any failure: a network error, a non-200 status, an RPC error, or
   * a reply without a result. A failed call must never look like an empty
   * result (that's what made a balance check read 0 during P0-1).
   */
  async call<T>(method: string, params?: Record<string, unknown>): Promise<T> {
    const id = this.nextId++;
    const body = JSON.stringify({ jsonrpc: "2.0", id, method, params: params ? [params] : [] });

    let response: Response;
    try {
      response = await fetch(this.url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(15_000),
      });
    } catch (err) {
      throw new RpcError(method, `can't reach ${this.name} at ${this.url} (${String(err)})`);
    }
    if (!response.ok) {
      throw new RpcError(method, `${this.name} answered HTTP ${response.status}`);
    }

    const reply = (await response.json()) as {
      result?: T;
      error?: { code: number; message: string; data?: unknown };
    };
    if (reply.error) {
      throw new RpcError(method, reply.error.message, reply.error.code, reply.error.data);
    }
    if (reply.result === undefined) {
      throw new RpcError(method, `${this.name} sent a reply without a result`);
    }
    return reply.result;
  }
}

// The RPC sends numbers as 0x-prefixed hex strings. Amounts can exceed 2^53,
// so we use bigint, never number.

/** 1000n -> "0x3e8" */
export function toHex(n: bigint): string {
  if (n < 0n) throw new RangeError(`negative value: ${n}`);
  return `0x${n.toString(16)}`;
}

/** "0x3e8" -> 1000n. Rejects anything that isn't 0x-prefixed hex. */
export function fromHex(s: string): bigint {
  if (!/^0x[0-9a-fA-F]+$/.test(s)) throw new RangeError(`not a 0x hex number: ${JSON.stringify(s)}`);
  return BigInt(s);
}
