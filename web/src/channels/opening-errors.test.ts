import assert from "node:assert/strict";
import { test } from "node:test";
import { NOT_ENOUGH_CKB, openingErrorText, RAN_OUT_OF_TIME } from "./opening-errors.ts";

// Exactly as a tester's page showed them on 2026-12-16.
const notEnough =
  'ErrorObject { code: ServerError(-32000), message: "Failed to build unsigned funding tx: Failed to build CKB tx: balance capacity error: `capacity not enough: `need more capacity, value=200.00001377``", data: None }';
const notFound =
  'ErrorObject { code: ServerError(-32000), message: "Channel not found error: Hash256(0xc1ccdc55f47be88f1bd21e6994c13f48657d8e6e803c9e115ada18c37f6cb92d)", data: None }';

test("a wallet that can't fund the channel gets plain words", () => {
  assert.equal(openingErrorText(new Error(notEnough)), NOT_ENOUGH_CKB);
});

test("a request Fiber dropped for time gets plain words", () => {
  assert.equal(openingErrorText(new Error(notFound)), RAN_OUT_OF_TIME);
});

test("any other Fiber error shows Fiber's own message without the wrapper", () => {
  const other = 'ErrorObject { code: ServerError(-32000), message: "Peer not found: \\"abc\\"", data: None }';
  assert.equal(openingErrorText(new Error(other)), 'Peer not found: \\"abc\\"');
});

test("errors that aren't Fiber's pass through unchanged", () => {
  assert.equal(openingErrorText(new Error("A channel needs at least 200 CKB")), "A channel needs at least 200 CKB");
  assert.equal(openingErrorText("the maker didn't connect"), "the maker didn't connect");
});
