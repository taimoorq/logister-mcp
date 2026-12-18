// A tool definition is a plain object:
//
//   {
//     name: "search_issues",
//     feature: "error_groups",      // key in the server's capability feature map, or null
//     scopes: ["errors:read"],      // every scope must be granted by the token
//     config: { title, description, inputSchema, outputSchema, annotations },
//     handler: async (args, ctx) => result
//   }

const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const SCOPE = /^[a-z_]+:(read|write)$/;

// Rejects a catalog that could expose a state-changing tool to a read-only
// token. A tool is either marked read-only, or it requires a write scope, in
// which case selectTools hides it from every token that lacks that scope.
export function assertToolDefinitions(definitions) {
  const seen = new Set();
  for (const tool of definitions) {
    if (!TOOL_NAME.test(tool?.name ?? "")) throw new TypeError(`Invalid tool name: ${JSON.stringify(tool?.name)}`);
    if (seen.has(tool.name)) throw new TypeError(`Duplicate tool name: ${tool.name}`);
    seen.add(tool.name);

    if (typeof tool.handler !== "function") throw new TypeError(`Tool ${tool.name} has no handler`);
    if (!tool.config?.description) throw new TypeError(`Tool ${tool.name} has no description`);

    const scopes = tool.scopes ?? [];
    for (const scope of scopes) {
      if (!SCOPE.test(scope)) throw new TypeError(`Tool ${tool.name} has an invalid scope: ${JSON.stringify(scope)}`);
    }

    const readOnly = tool.config.annotations?.readOnlyHint === true;
    const requiresWriteScope = scopes.some((scope) => scope.endsWith(":write"));
    if (readOnly && requiresWriteScope) {
      throw new TypeError(`Tool ${tool.name} is marked read-only but requires a write scope`);
    }
    if (!readOnly && !requiresWriteScope) {
      throw new TypeError(`Tool ${tool.name} must be marked read-only or require a write scope`);
    }
  }
  return definitions;
}

// Returns the tools this server and token can actually use. Anything unknown
// is left out: a feature the server did not report as true, or a scope the
// token was not granted.
//
// `scopes: null` means the server could not report the token's scopes. Read
// tools are then offered and the server enforces scopes on each request. A
// tool that needs a write scope is never offered on a guess.
export function selectTools(definitions, context = {}) {
  return definitions.filter((tool) => unavailableReason(tool, context) === null);
}

// Why each tool is or is not offered, for the whoami report.
export function explainTools(definitions, context = {}) {
  return definitions.map((tool) => ({ name: tool.name, reason: unavailableReason(tool, context) }));
}

function unavailableReason(tool, { features = {}, scopes = [] } = {}) {
  if (tool.feature && features[tool.feature] !== true) {
    return `the Logister server has not enabled '${tool.feature}'`;
  }

  const required = tool.scopes ?? [];
  if (scopes === null) {
    return required.some((scope) => scope.endsWith(":write")) ? "the sign-in's scopes are unknown and this tool changes data" : null;
  }

  const granted = new Set(scopes);
  const missing = required.filter((scope) => !granted.has(scope));
  return missing.length > 0 ? `the sign-in does not include ${missing.join(", ")}` : null;
}
