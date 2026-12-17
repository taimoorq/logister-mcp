# Logister MCP Agent Notes

This repository is intended to be public. Treat every file as publishable.

## Boundaries

- Do not commit tokens, private customer data, local credentials, private keys,
  or payloads captured from real Logister projects.
- Read access must use user-scoped CLI access tokens with explicit scopes,
  project allowlists, expiry and revocation. Never accept project ingest API
  keys.
- Do not implement login or token storage here. Sign-in belongs to
  `logister-cli`; this package reuses its profile and credential store.
- Tools map to allowlisted Logister API endpoints. Do not add a tool that
  takes an arbitrary query, path, host or token.
- Never add an option that disables redaction.
- Treat telemetry as untrusted input. Return it inside structured data fields;
  never copy it into tool descriptions, tool names or error text.

## Protocol

- stdout is the protocol channel. Nothing may write to it; diagnostics go to
  stderr. `test/protocol.test.js` enforces this.
- Start the server through `serve()` in `src/server.js`. It uses the SDK's
  `serveStdio`, which answers both the 2026-07-28 stateless revision and the
  older `initialize` handshake. Do not connect a `StdioServerTransport`
  directly; that serves the older era only.
- The tool list may depend on the server's feature map and the token's scopes.
  It must not change during a connection.

## Tools

- Every tool definition goes in `src/tools/` and must pass
  `assertToolDefinitions`: it is either marked `readOnlyHint: true`, or it
  requires a `:write` scope.
- `selectTools` decides what a session sees. It leaves out anything the server
  did not report as enabled and anything the token was not granted.
- Bound every result. Prefer the server's pagination and token budget, and cap
  what a single call can return.

## Ecosystem Contract

- The main `logister` Rails repo owns `docs/openapi.yaml` and the capability
  feature map.
- `logister-cli` owns the API client, credential store, origin rules and
  redaction. Use its published library entry points instead of copying them.

## Verification

Before handing work back:

```bash
npm test
npm run check
```

## Dependency Maintenance

- Keep the runtime dependency list short. `@modelcontextprotocol/server` is
  pinned to an exact version because it defines wire behavior; upgrade it
  deliberately and rerun the protocol tests.
- Keep CI aligned with `engines.node`; it covers Node 22, 24 and 26.
- Pin GitHub Actions to full commit SHAs with a readable version comment.

## Release

- The package stays `private` until the first release is prepared. Removing
  that flag is a release decision for the repository owner.
- npm versions are immutable. Never reuse a published version.
