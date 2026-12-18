import { catalogTools } from "./catalog.js";
import { assertToolDefinitions } from "./select.js";
import { whoamiTool } from "./whoami.js";

// Every tool this package can offer for one connection. Which of them a
// session gets is decided by selectTools from the server's features and the
// sign-in's scopes.
//
// `registered` returns the names of the tools the running server offers; whoami
// compares it with what the connection allows now.
export function buildTools({ connection, maxBytes, registered = () => [] }) {
  const definitions = [];
  definitions.push(
    whoamiTool({ connection, definitions: () => definitions, registered }),
    ...catalogTools({ connection, maxBytes })
  );
  return assertToolDefinitions(definitions);
}
