// A stand-in for the Logister CLI API, served over real HTTP on loopback. It
// records every request, checks the bearer token like the real server, and can
// be changed while a test runs through `state`.
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const TOKEN = "mcp-test-credential-0001";
export const UUID = "0b9d4c3e-6a51-4f0e-9c1d-2f7a8e5b4c3d";

export const ALL_FEATURES = Object.freeze({
  projects: true, project_summary: true, events: true, logs: true, error_groups: true, ai_context_bundles: true,
  correlations: true, traces: true, monitors: true, deployments: true, insights: true, metrics: true,
  error_group_mutations: false
});

export const READ_SCOPES = Object.freeze([
  "projects:read", "project_summary:read", "events:read", "errors:read", "ai_context:read",
  "traces:read", "monitors:read", "deployments:read", "insights:read", "metrics:read"
]);

let sequence = 0;

export async function startLogister({ features = ALL_FEATURES, scopes = READ_SCOPES, session = true, routes = {}, fallback } = {}) {
  const state = { features, scopes, session, routes, fallback: fallback ?? { items: [], next_cursor: null } };
  const requests = [];

  const server = createServer((request, response) => {
    const url = new URL(request.url, "http://fixture.local");
    requests.push({ method: request.method, path: url.pathname, search: url.search, query: url.searchParams, headers: request.headers });
    const reply = respond(state, url, request);
    response.statusCode = reply.status ?? 200;
    for (const [name, value] of Object.entries({ "content-type": "application/json", ...reply.headers })) response.setHeader(name, value);
    response.end(JSON.stringify(reply.body ?? null));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const host = `http://127.0.0.1:${server.address().port}`;
  // A config path that does not exist, so the developer's own Logister
  // profile and Keychain are never read.
  const config = join(tmpdir(), `logister-mcp-test-${process.pid}-${(sequence += 1)}`, "config.json");

  return {
    host,
    state,
    requests,
    // Requests other than the startup capability and session checks.
    dataRequests: () => requests.filter((entry) => !["/api/v1/cli/capabilities", "/api/v1/cli/session"].includes(entry.path)),
    env: (overrides = {}) => ({
      LOGISTER_CONFIG: config,
      LOGISTER_DISABLE_KEYCHAIN: "1",
      LOGISTER_HOST: host,
      LOGISTER_TOKEN: TOKEN,
      LOGISTER_PROJECT: "api",
      LOGISTER_RETRIES: "0",
      ...overrides
    }),
    close: () => new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())))
  };
}

function respond(state, url, request) {
  if (url.pathname === "/api/v1/cli/capabilities") {
    return {
      body: {
        server: "logister",
        server_version: "4.1.2",
        api_contract_version: "4.1",
        minimum_cli_version: "1.0.0",
        recommended_cli_version: "1.0.0",
        features: state.features
      }
    };
  }

  if (request.headers.authorization !== `Bearer ${TOKEN}`) {
    return { status: 401, body: { code: "unauthorized", message: "Authentication required." } };
  }

  if (url.pathname === "/api/v1/cli/session") {
    if (!state.session) return { status: 404, body: { code: "not_found", message: "Not found" } };
    return {
      body: {
        token: { uuid: UUID, name: "test laptop", scopes: state.scopes, expires_at: "2027-06-01T00:00:00Z", all_projects: false },
        accessible_project_count: 2,
        accessible_project_uuids: [UUID],
        accessible_projects_truncated: false,
        missing_recommended_scopes: READ_SCOPES.filter((scope) => !state.scopes.includes(scope))
      }
    };
  }

  const route = state.routes[url.pathname];
  if (typeof route === "function") return route({ url, request });
  if (route) return { body: route };
  return { body: state.fallback };
}
