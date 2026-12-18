import test from "node:test";
import assert from "node:assert/strict";
import { assertToolDefinitions, explainTools, selectTools } from "../src/tools/select.js";

const tool = (overrides = {}) => ({
  name: "search_issues",
  feature: "error_groups",
  scopes: ["errors:read"],
  config: { description: "Search issues.", annotations: { readOnlyHint: true } },
  handler: async () => ({ content: [] }),
  ...overrides
});

const names = (tools) => tools.map((entry) => entry.name);

test("selects a tool only when its feature is on and every scope is granted", () => {
  const context = tool({
    name: "get_issue_context",
    feature: "ai_context_bundles",
    scopes: ["errors:read", "ai_context:read"]
  });
  const definitions = [tool(), context];
  const features = { error_groups: true, ai_context_bundles: true };

  assert.deepEqual(names(selectTools(definitions, { features, scopes: ["errors:read", "ai_context:read"] })), [
    "search_issues",
    "get_issue_context"
  ]);
  assert.deepEqual(names(selectTools(definitions, { features, scopes: ["errors:read"] })), ["search_issues"]);
  assert.deepEqual(names(selectTools(definitions, { features: { error_groups: true }, scopes: ["errors:read", "ai_context:read"] })), [
    "search_issues"
  ]);
});

test("leaves a tool out when its feature is missing or not exactly true", () => {
  const scopes = ["errors:read"];

  assert.deepEqual(selectTools([tool()], { scopes }), []);
  assert.deepEqual(selectTools([tool()], { features: { error_groups: false }, scopes }), []);
  assert.deepEqual(selectTools([tool()], { features: { error_groups: "true" }, scopes }), []);
});

test("selects a tool with no feature and no scopes for any token", () => {
  assert.deepEqual(names(selectTools([tool({ name: "whoami", feature: null, scopes: [] })])), ["whoami"]);
});

test("accepts read-only tools and write tools that require a write scope", () => {
  const write = tool({
    name: "update_issue_status",
    scopes: ["errors:write"],
    config: { description: "Change status.", annotations: { readOnlyHint: false } }
  });

  assert.doesNotThrow(() => assertToolDefinitions([tool(), write]));
});

test("rejects a state-changing tool that a read-only token could reach", () => {
  const unguarded = tool({ config: { description: "Change status.", annotations: { readOnlyHint: false } } });
  const unmarked = tool({ config: { description: "Change status." } });

  assert.throws(() => assertToolDefinitions([unguarded]), /read-only or require a write scope/);
  assert.throws(() => assertToolDefinitions([unmarked]), /read-only or require a write scope/);
});

test("rejects a tool marked read-only that requires a write scope", () => {
  assert.throws(() => assertToolDefinitions([tool({ scopes: ["errors:write"] })]), /marked read-only but requires a write scope/);
});

test("rejects malformed definitions", () => {
  assert.throws(() => assertToolDefinitions([tool(), tool()]), /Duplicate tool name/);
  assert.throws(() => assertToolDefinitions([tool({ name: "Search-Issues" })]), /Invalid tool name/);
  assert.throws(() => assertToolDefinitions([tool({ handler: undefined })]), /no handler/);
  assert.throws(() => assertToolDefinitions([tool({ config: {} })]), /no description/);
  assert.throws(() => assertToolDefinitions([tool({ scopes: ["errors"] })]), /invalid scope/);
});

test("offers read tools, and never write tools, when the scopes are unknown", () => {
  const write = tool({
    name: "update_issue_status",
    feature: "error_group_mutations",
    scopes: ["errors:write"],
    config: { description: "Change status.", annotations: { readOnlyHint: false } }
  });
  const mixed = tool({ name: "assign_issue", scopes: ["errors:read", "errors:write"], config: { description: "Assign.", annotations: { readOnlyHint: false } } });
  const features = { error_groups: true, error_group_mutations: true };

  assert.deepEqual(names(selectTools([tool(), write, mixed], { features, scopes: null })), ["search_issues"]);
  // Unknown scopes do not override a feature the server has off.
  assert.deepEqual(selectTools([tool()], { features: {}, scopes: null }), []);
});

test("explains why a tool is not offered", () => {
  const context = tool({ name: "get_issue_context", feature: "ai_context_bundles", scopes: ["errors:read", "ai_context:read"] });
  const traces = tool({ name: "search_traces", feature: "traces", scopes: ["traces:read"] });

  assert.deepEqual(explainTools([tool(), context, traces], { features: { error_groups: true, ai_context_bundles: true }, scopes: ["errors:read"] }), [
    { name: "search_issues", reason: null },
    { name: "get_issue_context", reason: "the sign-in does not include ai_context:read" },
    { name: "search_traces", reason: "the Logister server has not enabled 'traces'" }
  ]);
});
