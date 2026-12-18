import test from "node:test";
import assert from "node:assert/strict";
import { errorResult, fitToBudget, maxResultBytes, successResult } from "../src/result.js";

test("a result within the limit is returned unchanged", () => {
  const payload = { items: [{ uuid: "a", message: "ok" }], next_cursor: null };
  const result = successResult(payload, { maxBytes: 10_000, paginated: true });

  assert.deepEqual(result.structuredContent, payload);
  assert.equal(result.content[0].text, JSON.stringify(payload));
  assert.equal("_truncated" in result.structuredContent, false);
  assert.equal(result.isError, undefined);
});

test("a result that is not an object is wrapped so it can be structured content", () => {
  assert.deepEqual(successResult([1, 2]).structuredContent, { result: [1, 2] });
  assert.deepEqual(successResult(null).structuredContent, { result: null });
});

test("shortening takes the mildest step that fits", () => {
  const record = { note: "n".repeat(5_000), lines: Array.from({ length: 30 }, (_, index) => `line ${index}`) };
  const fitted = fitToBudget(record, { maxBytes: 5_000, paginated: false });

  // 4000 characters is the first step; the 30-entry list is under its cap.
  assert.equal(fitted.value.note.length, 4_000 + "… [1000 more characters]".length);
  assert.equal(fitted.value.lines.length, 30);
  assert.match(fitted.value._truncated, /1 long text value cut and 0 nested list entries omitted/);
  assert.ok(Buffer.byteLength(fitted.text) <= 5_000);
  assert.equal(fitted.text, JSON.stringify(fitted.value));
});

test("shortening counts bytes, not characters", () => {
  const record = { note: "é".repeat(4_000) };
  const fitted = fitToBudget(record, { maxBytes: 5_000, paginated: false });

  assert.ok(Buffer.byteLength(fitted.text) <= 5_000);
  assert.ok(fitted.value.note.startsWith("é".repeat(1_500)));
});

test("a nested list is cut but the records of a page are kept", () => {
  const items = Array.from({ length: 30 }, (_, index) => ({ uuid: `r${index}`, tags: Array.from({ length: 400 }, (_, tag) => `tag-${tag}`) }));
  const page = fitToBudget({ items, next_cursor: "n" }, { maxBytes: 30_000, paginated: true });
  assert.equal(page.value.items.length, 30);
  assert.ok(page.value.items.every((item) => item.tags.length < 400));

  // The same shape that is not a page is an ordinary list and may be cut.
  const record = fitToBudget({ items }, { maxBytes: 30_000, paginated: false });
  assert.ok(record.value.items.length < 31);
});

test("returns nothing when even the smallest form is too large", () => {
  const items = Array.from({ length: 100 }, (_, index) => ({ uuid: `record-${index}`, message: "m".repeat(300) }));
  assert.equal(fitToBudget({ items }, { maxBytes: 10_000, paginated: true }), null);
  assert.equal(successResult({ items }, { maxBytes: 10_000, paginated: true }).structuredContent.error.kind, "too_large");
  assert.match(successResult({ blob: Array.from({ length: 9 }, () => ({ a: "b".repeat(250), c: "d".repeat(250), e: "f".repeat(250), g: "h".repeat(250), i: "j".repeat(250), k: "l".repeat(250) })) }, { maxBytes: 10_000 }).content[0].text, /Narrow the request/);
});

test("the result limit comes from the environment within bounds", () => {
  assert.equal(maxResultBytes({}), 60_000);
  assert.equal(maxResultBytes({ LOGISTER_MCP_MAX_RESULT_BYTES: "200000" }), 200_000);
  assert.equal(maxResultBytes({ LOGISTER_MCP_MAX_RESULT_BYTES: "10" }), 60_000);
  assert.equal(maxResultBytes({ LOGISTER_MCP_MAX_RESULT_BYTES: "99999999" }), 60_000);
  assert.equal(maxResultBytes({ LOGISTER_MCP_MAX_RESULT_BYTES: "lots" }), 60_000);
});

test("errors are classified by what the caller can do about them", () => {
  const kind = (error) => errorResult(error).structuredContent.error.kind;
  const failed = (fields) => Object.assign(new Error("Logister API request failed with HTTP " + fields.status), fields);

  assert.equal(kind(failed({ status: 403, exitCode: 3, requiredScopes: ["events:read", "errors:read"] })), "missing_scope");
  assert.equal(kind(failed({ status: 401, exitCode: 3, requiredScopes: [] })), "not_signed_in");
  assert.equal(kind(Object.assign(new Error("Missing Logister token."), { exitCode: 3 })), "not_signed_in");
  assert.equal(kind(failed({ status: 403, exitCode: 3, requiredScopes: [] })), "forbidden");
  assert.equal(kind(failed({ status: 404, exitCode: 1 })), "not_found");
  assert.equal(kind(failed({ status: 429, exitCode: 1, retryAfter: null })), "rate_limited");
  assert.equal(kind(failed({ status: 503, exitCode: 1, code: "query_timeout" })), "query_timeout");
  assert.equal(kind(Object.assign(new Error("feature off"), { exitCode: 4 })), "unsupported");
  assert.equal(kind(Object.assign(new Error("bad"), { exitCode: 2 })), "invalid_request");
  assert.equal(kind(failed({ status: 422, exitCode: 1 })), "invalid_request");
  assert.equal(kind(Object.assign(new Error("stopped"), { interrupted: true })), "cancelled");
  assert.equal(kind(new Error("socket hang up")), "failed");
  assert.equal(kind(undefined), "failed");

  const scopes = errorResult(failed({ status: 403, exitCode: 3, requiredScopes: ["events:read", "errors:read"] }));
  assert.match(scopes.content[0].text, /the scopes events:read, errors:read\. .* approve them, then restart/);
  assert.equal(errorResult(failed({ status: 429, exitCode: 1, retryAfter: 1_200 })).structuredContent.error.retry_after_seconds, 2);
  assert.match(errorResult(failed({ status: 429, exitCode: 1, retryAfter: null })).content[0].text, /Wait a minute/);
});

test("CLI flag names in messages become tool argument names", () => {
  const text = (message) => errorResult(Object.assign(new Error(message), { exitCode: 2 })).content[0].text;

  assert.equal(text("--token-budget must be between 1 and 100000."), "`token_budget` must be between 1 and 100000.");
  assert.equal(text("Use either --assigned or --assignee, not both."), "Use either `assigned` or `assignee`, not both.");
  assert.equal(text("Invalid --since value '--x'."), "Invalid `since` value '`x`'.");
  assert.equal(text("--q must be between 1 and 200 printable characters."), "`query` must be between 1 and 200 printable characters.");
  // A double dash inside a word is not a flag.
  assert.equal(text("release 1.0--rc is invalid"), "release 1.0--rc is invalid");
});
