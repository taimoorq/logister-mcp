// Command-line arguments. They only choose which saved Logister profile,
// project and server to use. There is no token argument: a token on a command
// line is visible to every process on the machine.

const VALUE_OPTIONS = new Set(["profile", "project", "host"]);

export const HELP = `logister-mcp: Model Context Protocol server for Logister

Usage:
  logister-mcp [--profile <name>] [--project <uuid-or-slug>] [--host <url>]
  logister-mcp --version
  logister-mcp --help

Runs over stdio and is started by an MCP client. Sign in first with the
Logister CLI: logister auth login --host <url>

Options:
  --profile <name>           Saved Logister CLI profile to use.
  --project <uuid-or-slug>   Default project for tools that take one.
  --host <url>               Logister server. Must match the profile's saved
                             server for its sign-in to be used.

Environment:
  LOGISTER_PROFILE, LOGISTER_PROJECT, LOGISTER_HOST, LOGISTER_TOKEN and the
  other LOGISTER_* settings of the Logister CLI.
  LOGISTER_MCP_MAX_RESULT_BYTES   Largest tool result, 10000 to 1000000.
                                  Default 60000.
`;

export function parseArgs(argv) {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--help" || argument === "-h") return { action: "help", options };
    if (argument === "--version" || argument === "-V") return { action: "version", options };

    const match = /^--([a-z]+)(?:=(.*))?$/s.exec(argument);
    if (!match || !VALUE_OPTIONS.has(match[1])) throw usageError(`Unknown argument: ${argument}`);

    const [, name, inline] = match;
    const value = inline ?? argv[(index += 1)];
    if (value === undefined || value === "" || value.startsWith("--")) throw usageError(`--${name} needs a value.`);
    if (name in options) throw usageError(`--${name} was given more than once.`);
    options[name] = value;
  }
  return { action: "serve", options };
}

function usageError(message) {
  const error = new Error(message);
  error.exitCode = 2;
  return error;
}
