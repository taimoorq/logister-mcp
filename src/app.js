// Process entry: read the arguments, look at the saved Logister sign-in, offer
// the tools it allows, and serve them over stdio.
import { HELP, parseArgs } from "./args.js";
import { createConnection } from "./connection.js";
import { maxResultBytes } from "./result.js";
import { serve } from "./server.js";
import { buildTools } from "./tools/index.js";
import { selectTools } from "./tools/select.js";
import { packageInfo } from "./version.js";

// Returns the stdio handle when serving, or null after printing help or the
// version. `stdout` is written only for --help and --version; while serving it
// carries the protocol and nothing else.
export async function start({ argv = [], env = process.env, stdout = process.stdout, stderr = process.stderr } = {}) {
  const { action, options } = parseArgs(argv);
  if (action === "help") {
    stdout.write(HELP);
    return null;
  }
  if (action === "version") {
    stdout.write(`${packageInfo.version}\n`);
    return null;
  }

  const connection = createConnection({ options, env });
  let registered = [];
  const definitions = buildTools({ connection, maxBytes: maxResultBytes(env), registered: () => registered });

  const state = await connection.discover();
  const tools = selectTools(definitions, state);
  registered = tools.map((tool) => tool.name);

  stderr.write(state.problem
    ? `logister-mcp ${packageInfo.version}: ${firstLine(state.problem)} Only whoami is available.\n`
    : `logister-mcp ${packageInfo.version}: connected to ${state.host} (profile ${state.profile}), ${tools.length} tools.\n`);

  return serve({ tools });
}

function firstLine(text) {
  return String(text).split("\n", 1)[0];
}
