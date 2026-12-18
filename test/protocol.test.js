import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { ISOLATED_ENV, handshake, runSession, statelessMeta } from "./helpers/stdio-session.js";
import { packageInfo } from "../src/version.js";

const FIXTURE = fileURLToPath(new URL("./fixtures/fixture-server.js", import.meta.url));
const BIN = fileURLToPath(new URL("../bin/logister-mcp.js", import.meta.url));
const PROBE = fileURLToPath(new URL("./fixtures/environment-probe.js", import.meta.url));

const listTools = { jsonrpc: "2.0", id: "list", method: "tools/list", params: {} };
const call = (id, name, args = {}) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } });
const toolNames = (session) => session.responses.get("list").result.tools.map((tool) => tool.name);

for (const version of ["2025-06-18", "2025-11-25"]) {
  test(`negotiates ${version} with a handshake client`, async () => {
    const session = await runSession(FIXTURE, [...handshake(version), listTools]);

    const initialized = session.responses.get("init").result;
    assert.equal(initialized.protocolVersion, version);
    assert.deepEqual(initialized.serverInfo, { name: packageInfo.name, version: packageInfo.version });
    assert.deepEqual(toolNames(session), ["whoami", "always_fails", "noisy"]);
  });
}

test("serves a stateless 2026-07-28 client without a handshake", async () => {
  const _meta = statelessMeta();
  const session = await runSession(FIXTURE, [
    { jsonrpc: "2.0", id: "discover", method: "server/discover", params: { _meta } },
    { jsonrpc: "2.0", id: "list", method: "tools/list", params: { _meta } },
    { jsonrpc: "2.0", id: "whoami", method: "tools/call", params: { name: "whoami", arguments: {}, _meta } }
  ]);

  assert.ok(session.responses.get("discover").result.supportedVersions.includes("2026-07-28"));
  assert.deepEqual(toolNames(session), ["whoami", "always_fails", "noisy"]);
  const result = session.responses.get("whoami").result;
  assert.equal(result.resultType, "complete");
  assert.deepEqual(result.structuredContent, { scopes: [], project_count: 2 });
});

test("advertises read-only tools as read-only", async () => {
  const session = await runSession(FIXTURE, [...handshake("2025-11-25"), listTools]);

  for (const tool of session.responses.get("list").result.tools) {
    assert.equal(tool.annotations.readOnlyHint, true, tool.name);
  }
});

test("returns structured content together with a text copy", async () => {
  const session = await runSession(FIXTURE, [...handshake("2025-11-25"), call("whoami", "whoami")], {
    env: { FIXTURE_SCOPES: JSON.stringify(["projects:read"]) }
  });

  const result = session.responses.get("whoami").result;
  assert.deepEqual(result.structuredContent, { scopes: ["projects:read"], project_count: 2 });
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
});

test("reports failures and bad arguments as tool errors, and unknown tools as protocol errors", async () => {
  const session = await runSession(FIXTURE, [
    ...handshake("2025-11-25"),
    call("failed", "always_fails", { reason: "rate limited" }),
    call("invalid", "always_fails", {}),
    call("unknown", "no_such_tool")
  ]);

  const failed = session.responses.get("failed").result;
  assert.equal(failed.isError, true);
  assert.equal(failed.content[0].text, "failed: rate limited");
  assert.equal(session.responses.get("invalid").result.isError, true);
  assert.equal(session.responses.get("unknown").error.code, -32602);
});

test("keeps stdout to protocol frames and exits when stdin closes", async () => {
  const session = await runSession(FIXTURE, [...handshake("2025-11-25"), call("noisy", "noisy")]);

  assert.equal(session.responses.get("noisy").result.content[0].text, "ok");
  assert.match(session.stderr, /fixture diagnostic/);
  for (const line of session.lines) {
    assert.equal(JSON.parse(line).jsonrpc, "2.0");
  }
  assert.deepEqual(session.exit, { code: 0, signal: null });
});

test("hides tools the server has not enabled or the token may not use", async () => {
  const list = async (features, scopes) =>
    toolNames(
      await runSession(FIXTURE, [...handshake("2025-11-25"), listTools], {
        env: { FIXTURE_FEATURES: JSON.stringify(features), FIXTURE_SCOPES: JSON.stringify(scopes) }
      })
    );
  const everything = { traces: true, error_group_mutations: true };

  assert.ok(!(await list({}, ["traces:read"])).includes("search_traces"), "feature off");
  assert.ok(!(await list({ traces: true }, [])).includes("search_traces"), "scope missing");
  assert.ok((await list({ traces: true }, ["traces:read"])).includes("search_traces"), "feature on and scope granted");

  assert.ok(!(await list(everything, ["traces:read"])).includes("update_issue_status"), "read-only token");
  assert.ok((await list(everything, ["errors:write"])).includes("update_issue_status"), "write token");
});

test("the packaged binary starts and shuts down cleanly, without the developer's sign-in", async () => {
  const session = await runSession(BIN, [
    ...handshake("2025-11-25"),
    { jsonrpc: "2.0", id: "who", method: "tools/call", params: { name: "whoami", arguments: {} } }
  ]);

  assert.equal(session.responses.get("init").result.serverInfo.name, packageInfo.name);
  // With a real profile in reach this would name that profile's server.
  const who = session.responses.get("who").result.structuredContent;
  assert.equal(who.connected, false);
  assert.match(who.problem, /^No Logister server is configured/);
  assert.deepEqual(session.exit, { code: 0, signal: null });
});

test("test servers are started without the environment of whoever runs the tests", async () => {
  const marker = "LOGISTER_MCP_TEST_LEAK_MARKER";
  process.env[marker] = "1";
  try {
    const session = await runSession(PROBE, [{ jsonrpc: "2.0", id: "env", method: "probe" }]);
    const seen = session.responses.get("env").result;
    assert.equal(seen.names.includes(marker), false);
    assert.equal(seen.names.includes("HOME"), false);
    assert.equal(seen.logister_config, ISOLATED_ENV.LOGISTER_CONFIG);
    assert.equal(seen.keychain_disabled, "1");
  } finally {
    delete process.env[marker];
  }
});
