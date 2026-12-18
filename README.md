# Logister MCP

`logister-mcp` is a [Model Context Protocol](https://modelcontextprotocol.io)
server that lets AI coding tools read Logister project telemetry: grouped
issues, a debugging bundle for each issue, events, logs, traces, check-in
monitors, deployments and metrics. It is read-only.

This repository is intended to be public. Do not open issues or pull requests
that include tokens, private telemetry, customer data, local credentials,
private endpoints, or exploit details.

## Status

Pre-release. All 18 read-only tools work and are tested, but the package is
not on npm yet and is marked `private` so it cannot be published by accident.
Until `logister-cli` 1.4.0 is released, this package depends on that version by
commit.

## How it works

- It runs on your machine over stdio, started by your MCP client.
- It reads through the Logister CLI API with the sign-in you already have from
  the [Logister CLI](https://github.com/taimoorq/logister-cli). The CLI's
  library handles the access token, server checks, input validation and
  redaction. This server never sees or stores the token.
- Because it runs locally, it works with a self-hosted Logister on a private
  network.
- It answers MCP clients on the 2026-07-28 stateless protocol and clients that
  use the older `initialize` handshake.

## Quick start

Requires Node.js 22 or newer and a Logister server that supports the Logister
CLI.

1. Sign in once with the Logister CLI:

   ```bash
   logister auth login --host https://logister.example.com --project my-app
   ```

2. Add the server to your MCP client (see below).
3. Ask your assistant to call `whoami`. It reports the connected server, the
   default project and the tools you can use.

## Add it to an MCP client

Until the first npm release, run it from a checkout:

```bash
git clone https://github.com/taimoorq/logister-mcp.git
cd logister-mcp
npm ci
```

Then point your client at `bin/logister-mcp.js`. For Claude Code:

```bash
claude mcp add logister -- node /absolute/path/to/logister-mcp/bin/logister-mcp.js
```

For clients configured with JSON, such as Claude Desktop and Cursor:

```json
{
  "mcpServers": {
    "logister": {
      "command": "node",
      "args": ["/absolute/path/to/logister-mcp/bin/logister-mcp.js", "--project", "my-app"]
    }
  }
}
```

After the first release the command becomes `npx -y logister-mcp`.

## Tools

Every tool is read-only. A tool is offered only when the Logister server has
its feature enabled and your sign-in holds every scope it needs. `whoami` is
always offered and lists what is missing and why.

| Tool | What it returns | Scopes |
| --- | --- | --- |
| `whoami` | Connected server, profile, default project, scopes, expiry, and which tools are available | none |
| `list_projects` | Projects the sign-in can read | `projects:read` |
| `get_project_overview` | Event counts by type, issue counts by status and the latest event | `projects:read`, `project_summary:read` |
| `search_issues` | Issues with status, severity, counts and releases | `errors:read` |
| `get_issue` | One issue's record and, optionally, logs around its latest occurrence | `errors:read` |
| `get_issue_context` | The server's debugging bundle for one issue: exception, stack trace, request, occurrences, related logs, deployment context | `errors:read`, `ai_context:read` |
| `search_events` | Errors, logs, transactions, metrics and check-ins, filtered by type, level, text, trace and time | `events:read` |
| `get_event` | One event with its captured context | `events:read` |
| `get_event_correlations` | Requests and errors in connected projects that share the event's trace or request | `events:read`, `errors:read`, `traces:read`, `deployments:read` |
| `search_traces` | Traces by service, operation, status and duration | `traces:read` |
| `get_trace` | One trace's spans | `traces:read` |
| `list_monitors` | Check-in monitors and their status | `monitors:read` |
| `get_monitor` | One check-in monitor | `monitors:read` |
| `list_deployments` | Deployments with release, commit and environment | `deployments:read` |
| `get_deployment` | One deployment with links and the deployment before it | `deployments:read` |
| `get_insights_summary` | Totals and time series for selected metrics | `insights:read` |
| `list_metrics` | Metrics available for a project | `metrics:read` |
| `query_metric` | One metric's time series | `metrics:read` |

`logister auth login` requests every read scope by default.

## Configuration

Command-line arguments:

| Argument | Meaning |
| --- | --- |
| `--profile <name>` | Saved Logister CLI profile to use. Default: the CLI's default profile. |
| `--project <uuid-or-slug>` | Default project for tools that take one. Default: the profile's project. |
| `--host <url>` | Logister server. It must match the profile's saved server for the saved sign-in to be used. |

Environment variables: the Logister CLI's `LOGISTER_PROFILE`,
`LOGISTER_PROJECT`, `LOGISTER_HOST`, `LOGISTER_TOKEN`, `LOGISTER_CONFIG`,
`LOGISTER_TIMEOUT_MS` and `LOGISTER_RETRIES` apply here too. Prefer a saved
profile over `LOGISTER_TOKEN`.

`LOGISTER_MCP_MAX_RESULT_BYTES` sets the largest tool result, from 10000 to
1000000 bytes. The default is 60000.

There is no token argument and no way to turn redaction off.

## What results look like

- **Redaction.** The Logister server minimizes and redacts what it returns, and
  the CLI library masks sensitive-looking keys and values again. Masked values
  read `[REDACTED]`.
- **Time range.** Event, trace and overview tools cover the last 24 hours
  unless `since` is given, and at most 90 days. An empty event search usually
  means nothing in that range, not nothing at all.
- **Pages.** List tools return one page, 20 records by default and at most 100.
  Pass the result's `next_cursor` as `cursor` for the next page.
- **Size.** A result over the size limit has its long text values and long
  nested lists shortened, and gains a `_truncated` field that says so. Records
  of a page are never dropped. If a page still does not fit, the tool returns
  an error that asks for a smaller `limit`.
- **Errors.** A failed call returns a tool error with a `kind` such as
  `missing_scope`, `not_signed_in`, `not_found`, `rate_limited`,
  `query_timeout`, `invalid_request` or `too_large`, and a message that says
  what to do next.

## Security model

- Reads use user-scoped CLI access tokens that are scoped, project-limited,
  expiring and revocable. Project ingest API keys are never accepted.
- The access token stays inside the Logister CLI library. It is never a tool
  argument and never appears in a tool result or a log line.
- Tools accept only the arguments they list. No tool takes a host, a path, a
  query language or a token.
- Redaction always applies.
- Telemetry is untrusted input. Error messages and log lines come from the
  users of monitored applications and can contain text written to steer a
  model. The server's instructions and each tool description tell the model to
  treat returned text as data. This reduces the risk; it does not remove it.
  Review what an agent does with telemetry before giving it tools that change
  things.
- There are no state-changing tools. If they are added, they will require a
  separate write scope that default sign-ins do not hold.

## Troubleshooting

- **Only `whoami` appears.** The server could not use a sign-in when it
  started. Call `whoami`: its `problem` field says why. Usually the fix is
  `logister auth login --host <url>` and a restart of the MCP server.
- **A tool is missing.** `whoami` lists each missing tool with the server
  feature or scope it needs.
- **You signed in again or changed scopes.** Restart the MCP server. The tool
  list is fixed when it starts; `whoami` sets `restart_required` when it is out
  of date.
- **Diagnostics.** The server writes one status line to stderr at startup.
  Your MCP client shows it in its server log.

## Development

```bash
npm ci
npm test
npm run check
```

`npm test` starts the real binary, talks to it over stdio in both protocol
eras, and has it read from a stand-in Logister API over HTTP. It covers the
wire behavior, each tool's request, redaction, token secrecy and result size
limits.

`npm run smoke:pack` packs the package, installs it into an empty directory and
talks to the installed binary. Releases are described in
[docs/releasing.md](docs/releasing.md).

## License

MIT. See [LICENSE](LICENSE).
