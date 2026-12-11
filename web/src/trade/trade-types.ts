// What a browser trade (trade.ts) works with: the node calls it makes, which fiber-js's Fiber has, the
// swap service's calls, and what it reports back. Tests pass stand-ins for the node and the service.
import type {
  GetPaymentCommandParams,
  InvoiceParams,
  NewInvoiceParams,
  ParseInvoiceParams,
  SendPaymentCommandParams,
} from "@nervosnetwork/fiber-js";
import type { Invoice } from "../../../swap/protocol/checks.ts";
import type { QuoteReply, StartReply } from "./service-api.ts";

export type Payment = { status: string; failed_error?: string };

/** The node calls a trade makes. */
export interface TradeNode {
  nodeInfo(): Promise<{ pubkey: string }>;
  newInvoice(
    params: NewInvoiceParams,
  ): Promise<{ invoice_address: string; invoice: { data: { payment_hash: `0x${string}` } } }>;
  parseInvoice(params: ParseInvoiceParams): Promise<{ invoice: Invoice }>;
  sendPayment(params: SendPaymentCommandParams): Promise<Payment>;
  getInvoice(params: InvoiceParams): Promise<{ status: string }>;
  getPayment(params: GetPaymentCommandParams): Promise<Payment>;
  cancelInvoice(params: InvoiceParams): Promise<unknown>;
}

/** The swap service's calls (service-api.ts). */
export type Service = {
  quote(traderPubkey: string, maxCkb: bigint): Promise<QuoteReply>;
  start(quoteId: string, traderInvoice: string): Promise<StartReply>;
};

export type Quote = { quoteId: string; ckb: bigint; cwbtc: bigint; ckbPerBtc: string; expiresAtMs: number };
export type Step = "invoiced" | "started" | "paid" | "received" | "completed";

/** A swap that stopped after it began. `funds` says what happened to the trader's side. */
export class TradeStopped extends Error {
  readonly funds: string;
  constructor(reason: string, funds: string) {
    super(reason);
    this.name = "TradeStopped";
    this.funds = funds;
  }
}
