// The link to one Logister server, through the Logister CLI library. The
// library owns sign-in, the access token, capability checks, input validation
// and redaction; this module never sees the token.
import { createReader } from "logister-cli";
import { packageInfo } from "./version.js";

// Discovery runs before the server answers its first request, so it must not
// wait long for an unreachable Logister server.
const DISCOVERY_TIMEOUT_MS = 5_000;
const SCOPE = /^[a-z_]+:(read|write)$/;

export function createConnection({ options = {}, env = process.env, readerFactory = createReader } = {}) {
  let pending = null;

  const open = (overrides = {}) => readerFactory({
    client: { name: packageInfo.name, version: packageInfo.version },
    env,
    profile: options.profile,
    host: options.host,
    project: options.project,
    ...overrides
  });

  // The reader used for tool calls. Opened on first use and kept, so the
  // credential store and capability endpoint are not read on every call.
  function reader() {
    if (!pending) {
      pending = open().catch((error) => {
        pending = null;
        throw error;
      });
    }
    return pending;
  }

  // Forget the kept reader so the next call picks up a new sign-in.
  function reset() {
    pending = null;
  }

  // A fresh look at the saved sign-in, the token's scopes and the server's
  // features. Never throws: anything that prevents use is reported as `problem`.
  //
  // `scopes` is null when the server cannot report them and the saved profile
  // does not list them either.
  async function discover({ signal } = {}) {
    const state = {
      host: null,
      profile: null,
      project: null,
      signedIn: false,
      credentialSource: null,
      cliVersion: null,
      server: null,
      features: {},
      scopes: [],
      token: null,
      accessibleProjectCount: null,
      missingRecommendedScopes: [],
      problem: null
    };

    let fresh;
    try {
      fresh = await open({ timeoutMs: DISCOVERY_TIMEOUT_MS, retries: 0 });
    } catch (error) {
      return { ...state, problem: `The saved Logister configuration could not be loaded. ${error.message}` };
    }
    Object.assign(state, {
      host: fresh.host,
      profile: fresh.profile,
      project: fresh.project,
      credentialSource: fresh.credentialSource,
      cliVersion: fresh.version
    });

    if (!fresh.host) {
      return { ...state, problem: "No Logister server is configured. Run `logister auth login --host <url>` in a terminal, then restart this MCP server." };
    }

    try {
      const capabilities = await fresh.capabilities({ signal });
      state.server = {
        version: capabilities.server_version ?? null,
        api_contract_version: capabilities.api_contract_version ?? null
      };
      state.features = capabilities.features ?? {};
    } catch (error) {
      return { ...state, problem: error.message };
    }

    if (!fresh.authenticated) {
      return { ...state, problem: `Not signed in to ${fresh.host}. Run \`logister auth login --host ${fresh.host}\` in a terminal, then restart this MCP server.` };
    }

    try {
      const session = await fresh.session({ signal });
      const token = session?.token && typeof session.token === "object" ? session.token : {};
      state.signedIn = true;
      state.scopes = validScopes(token.scopes);
      state.token = {
        name: typeof token.name === "string" ? token.name : null,
        expires_at: typeof token.expires_at === "string" ? token.expires_at : null,
        all_projects: typeof token.all_projects === "boolean" ? token.all_projects : null
      };
      state.accessibleProjectCount = Number.isInteger(session?.accessible_project_count) ? session.accessible_project_count : null;
      state.missingRecommendedScopes = validScopes(session?.missing_recommended_scopes);
    } catch (error) {
      if (error?.status !== 404) return { ...state, problem: error.message };
      // An older server has no session endpoint. Fall back to the scopes the
      // CLI saved at login; with neither, the server still enforces scopes on
      // every request.
      state.signedIn = true;
      state.scopes = fresh.savedScopes.length > 0 ? validScopes(fresh.savedScopes) : null;
    }

    return state;
  }

  return Object.freeze({ reader, reset, discover });
}

function validScopes(value) {
  return Array.isArray(value) ? value.filter((scope) => typeof scope === "string" && SCOPE.test(scope)) : [];
}
