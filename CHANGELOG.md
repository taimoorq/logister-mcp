# Changelog

## v0.1.0 - 2026-12-18

First public release.

- Add 18 read-only tools: `whoami`, `list_projects`, `get_project_overview`,
  `search_issues`, `get_issue`, `get_issue_context`, `search_events`,
  `get_event`, `get_event_correlations`, `search_traces`, `get_trace`,
  `list_monitors`, `get_monitor`, `list_deployments`, `get_deployment`,
  `get_insights_summary`, `list_metrics` and `query_metric`.
- Read through the `logister-cli` library, which keeps the access token, checks
  server features, validates input and redacts results. Reuse the sign-in saved
  by `logister auth login`.
- Offer a tool only when the Logister server has its feature enabled and the
  sign-in holds every scope it needs. `whoami` is always offered and explains
  what is missing.
- Bound every result: long values are shortened and marked with `_truncated`;
  records of a page are never dropped.
- Return failures as tool errors with a stable `kind` and a next step.
- Say in each event, trace and overview tool that it covers the last 24 hours
  unless `since` is set.
- Accept `--profile`, `--project` and `--host`. There is no token argument and
  no way to turn redaction off.
- Send server instructions and tool descriptions that mark telemetry as
  untrusted input.
- stdio server built on `@modelcontextprotocol/server` that answers both the
  2026-07-28 stateless revision and the older `initialize` handshake.
- Add release workflows: a tag on `main` publishes the tested tarball to npm
  with provenance and then creates the GitHub release. A package that is
  private, or that depends on something other than a registry version, is
  refused.
- Install from npm with `npx -y logister-mcp`. The package needs Node.js 22 or
  newer and depends on `logister-cli` 1.4.0 or newer.
