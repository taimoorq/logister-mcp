// whoami is always offered. It reports the connection as it is now, so it is
// also how a user finds out why the other tools are missing.
import * as z from "zod/v4";
import { packageInfo } from "../version.js";
import { explainTools } from "./select.js";

export function whoamiTool({ connection, definitions, registered }) {
  return {
    name: "whoami",
    feature: null,
    scopes: [],
    config: {
      title: "Check the Logister connection",
      description: "Report which Logister server and profile this MCP server uses, the default project, the sign-in's scopes and expiry, and which tools are available and why any are not. Call it first, and again after the user signs in or changes access.",
      inputSchema: z.object({}).strict(),
      annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false }
    },
    handler: async (_args, context) => {
      // Look again on every call, and let later tool calls use what was found.
      connection.reset();
      const state = await connection.discover({ signal: context?.signal });
      const report = describe(state, { definitions: definitions(), registered: registered() });
      return { content: [{ type: "text", text: JSON.stringify(report) }], structuredContent: report };
    }
  };
}

export function describe(state, { definitions, registered }) {
  const explained = explainTools(definitions, state);
  const usable = explained.filter((tool) => tool.reason === null).map((tool) => tool.name);
  // Without a connection the features and scopes are unknown, so the per-tool
  // reasons would mislead. The problem itself is the reason.
  const unavailable = explained
    .filter((tool) => tool.reason !== null)
    .map(({ name, reason }) => ({ name, reason: state.problem ? "not connected" : reason }));
  // The tool list was fixed when this process started. A new sign-in or a
  // server change shows up here first.
  const restartRequired = usable.length !== registered.length || usable.some((name) => !registered.includes(name));

  return prune({
    connected: state.signedIn && !state.problem,
    problem: state.problem,
    server: state.host ? { host: state.host, ...(state.server ?? {}) } : null,
    profile: state.profile,
    default_project: state.project,
    sign_in: state.signedIn
      ? {
          source: state.credentialSource,
          name: state.token?.name ?? null,
          expires_at: state.token?.expires_at ?? null,
          all_projects: state.token?.all_projects ?? null,
          scopes: state.scopes ?? "unknown: this Logister server does not report them",
          missing_recommended_scopes: state.missingRecommendedScopes,
          accessible_project_count: state.accessibleProjectCount
        }
      : null,
    tools: { available: usable, unavailable },
    restart_required: restartRequired,
    restart_reason: restartRequired
      ? "The sign-in or the server's features changed after this MCP server started. Restart it to refresh the tool list."
      : null,
    versions: { logister_mcp: packageInfo.version, logister_cli: state.cliVersion }
  });
}

function prune(value) {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined));
}
