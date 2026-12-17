# Changelog

## Unreleased

- Repository skeleton: stdio server built on `@modelcontextprotocol/server`
  that answers both the 2026-07-28 stateless revision and the older
  `initialize` handshake.
- Tool selection by server feature and token scope, with a check that a
  state-changing tool always requires a write scope.
- Protocol tests that drive a fixture server over stdio.
- No tools yet. The package is `private` and unpublished.
