// Turns Logister API results and failures into MCP tool results.
//
// A tool result goes straight into a model's context, so its size is bounded
// here. Long strings and long nested lists are shortened step by step until the
// result fits. The records of a paginated list are never dropped, because the
// page's next_cursor already points past them.

const DEFAULT_MAX_RESULT_BYTES = 60_000;
const SHRINK_STEPS = Object.freeze([
  { string: 4_000, list: 200 },
  { string: 1_500, list: 50 },
  { string: 500, list: 20 },
  { string: 200, list: 8 }
]);

export function maxResultBytes(env = process.env) {
  const value = Number(env.LOGISTER_MCP_MAX_RESULT_BYTES);
  return Number.isInteger(value) && value >= 10_000 && value <= 1_000_000 ? value : DEFAULT_MAX_RESULT_BYTES;
}

export function successResult(payload, { maxBytes = DEFAULT_MAX_RESULT_BYTES, paginated = false } = {}) {
  const record = payload && typeof payload === "object" && !Array.isArray(payload) ? payload : { result: payload ?? null };
  const fitted = fitToBudget(record, { maxBytes, paginated });
  if (!fitted) {
    return failure("too_large", paginated
      ? `The page is larger than this server's ${maxBytes}-byte result limit, even with long values shortened. Ask for fewer records with a smaller \`limit\`, or narrow the filters.`
      : `The record is larger than this server's ${maxBytes}-byte result limit, even with long values shortened. Narrow the request if the tool has filters.`);
  }
  return { content: [{ type: "text", text: fitted.text }], structuredContent: fitted.value };
}

export function fitToBudget(record, { maxBytes, paginated }) {
  const text = JSON.stringify(record);
  if (Buffer.byteLength(text) <= maxBytes) return { value: record, text };

  for (const step of SHRINK_STEPS) {
    const cut = { strings: 0, entries: 0 };
    const value = Object.fromEntries(Object.entries(record).map(([key, child]) => [
      key,
      // Dropping records from a page would silently skip them on the next page.
      paginated && key === "items" && Array.isArray(child) ? child.map((item) => shrink(item, step, cut)) : shrink(child, step, cut)
    ]));
    value._truncated = [
      `Shortened to fit ${maxBytes} bytes:`,
      `${cut.strings} long text value${cut.strings === 1 ? "" : "s"} cut and ${cut.entries} nested list entr${cut.entries === 1 ? "y" : "ies"} omitted.`,
      "Narrow the request to see complete values."
    ].join(" ");
    const shortened = JSON.stringify(value);
    if (Buffer.byteLength(shortened) <= maxBytes) return { value, text: shortened };
  }
  return null;
}

function shrink(node, step, cut) {
  if (typeof node === "string") {
    if (node.length <= step.string) return node;
    cut.strings += 1;
    return `${node.slice(0, step.string)}… [${node.length - step.string} more characters]`;
  }
  if (Array.isArray(node)) {
    const kept = node.slice(0, step.list).map((item) => shrink(item, step, cut));
    if (node.length > step.list) {
      cut.entries += node.length - step.list;
      kept.push(`[${node.length - step.list} more entries omitted]`);
    }
    return kept;
  }
  if (node && typeof node === "object") {
    return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, shrink(child, step, cut)]));
  }
  return node;
}

// Maps a failure from the Logister CLI library to a tool error the model can
// act on. `kind` is stable; the message is for the model and the user.
//
// `notFound` replaces the default explanation of a 404, for a tool whose
// endpoint answers 404 for more than a missing record.
export function errorResult(error, { notFound } = {}) {
  const { kind, message, ...details } = classify(error);
  return failure(kind, kind === "not_found" && notFound ? notFound : message, details);
}

export function failure(kind, message, details = {}) {
  return {
    content: [{ type: "text", text: message }],
    structuredContent: { error: { kind, message, ...details } },
    isError: true
  };
}

function classify(error) {
  const status = error?.status;
  const code = error?.code;
  const message = argumentNames(String(error?.message || "Logister request failed."));

  if (error?.interrupted || error?.name === "AbortError") return { kind: "cancelled", message: "The request was cancelled." };

  const scopes = Array.isArray(error?.requiredScopes) ? error.requiredScopes : [];
  if (scopes.length > 0) {
    return {
      kind: "missing_scope",
      required_scopes: scopes,
      message: `The Logister sign-in does not include the ${scopes.length === 1 ? "scope" : "scopes"} ${scopes.join(", ")}. Ask the user to run \`logister auth login\` again and approve ${scopes.length === 1 ? "it" : "them"}, then restart this MCP server.`
    };
  }
  if (status === 401 || (error?.exitCode === 3 && !status)) {
    return { kind: "not_signed_in", message: `${message}\nAfter the user signs in, call whoami to confirm the connection.` };
  }
  if (status === 403) return { kind: "forbidden", message };
  if (status === 404) {
    return { kind: "not_found", message: "Logister has no such record in this project, or this sign-in cannot access it. Check the identifier and the project." };
  }
  if (status === 429) {
    const seconds = Number.isFinite(error?.retryAfter) && error.retryAfter > 0 ? Math.ceil(error.retryAfter / 1000) : null;
    return {
      kind: "rate_limited",
      ...(seconds ? { retry_after_seconds: seconds } : {}),
      message: `Logister is rate limiting this sign-in. Wait ${seconds ? `${seconds} seconds` : "a minute"} before the next call.`
    };
  }
  if (code === "query_timeout") {
    return { kind: "query_timeout", message: "Logister stopped the query because it ran too long. Narrow the time range or add filters, then try again." };
  }
  if (error?.exitCode === 4) return { kind: "unsupported", message };
  if (error?.exitCode === 2 || status === 400 || status === 422) return { kind: "invalid_request", message };
  return { kind: "failed", message };
}

// Validation messages come from the CLI and name its flags. Tool arguments use
// the same words in snake_case.
function argumentNames(message) {
  const aliases = { q: "query", env: "environment" };
  return message.replace(/(^|[\s'"(])--([a-z]+(?:-[a-z]+)*)/g, (_, lead, flag) => `${lead}\`${aliases[flag] || flag.replaceAll("-", "_")}\``);
}
