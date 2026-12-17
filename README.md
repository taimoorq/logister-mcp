# Logister MCP

`logister-mcp` is a [Model Context Protocol](https://modelcontextprotocol.io)
server that lets AI coding tools read Logister project telemetry: grouped
issues, redacted investigation context, events, logs, traces, deployments and
metrics.

This repository is public. Do not open issues or pull requests that include
tokens, private telemetry, customer data, local credentials, private endpoints,
or exploit details.

## Status

Pre-release skeleton. The protocol layer and the tool-selection rules are in
place and tested, but the tool catalog is empty and the package is marked
`private` so it cannot be published by accident. It does not talk to a
Logister server yet.

## How it will work

- It runs locally over stdio, started by an MCP client.
- It reads through the Logister CLI API (`/api/v1/cli/*`) with a user-scoped
  CLI access token. You sign in once with the
  [Logister CLI](https://github.com/taimoorq/logister-cli)
  (`logister auth login`); this server reuses that profile and never handles
  login or token storage itself.
- It serves MCP clients on the stateless 2026-07-28 protocol revision and
  clients that still use the `initialize` handshake (2025-11-25 and earlier).
- The tool list follows the server and the token: a tool appears only when the
  Logister server reports its feature as enabled and the token holds every
  scope it needs.

## Planned tools

All read-only in the first release.

| Tool | Reads |
| --- | --- |
| `whoami` | Token scopes, expiry and accessible project count |
| `list_projects`, `get_project_overview` | Projects and a recent summary |
| `search_issues`, `get_issue`, `get_issue_context` | Grouped issues and the redacted AI context bundle |
| `search_events`, `get_event`, `get_event_correlations` | Events, logs and related requests |
| `search_traces`, `get_trace` | Traces |
| `list_monitors`, `get_monitor` | Check-in monitors |
| `list_deployments`, `get_deployment` | Deployment history |
| `get_insights_summary`, `list_metrics`, `query_metric` | Insights and metric series |

## Security model

- Reads use user-scoped CLI access tokens that are scoped, project-limited,
  expiring and revocable. Project ingest API keys are never accepted.
- Tokens are never tool arguments and never appear in tool results or logs.
- Server-side redaction always applies. There is no unredacted mode.
- Telemetry is untrusted input. Error messages and log lines come from the
  users of monitored applications and may contain text written to steer a
  model. Tools return it as data and describe it as such.
- State-changing tools, when they exist, require a separate write scope that
  default logins do not request.

## Development

Requires Node.js 22 or newer.

```bash
npm ci
npm test
npm run check
```

`npm test` drives a fixture server over stdio in both protocol eras, so it
covers the wire behavior and not only helper functions.

## License

MIT. See [LICENSE](LICENSE).
