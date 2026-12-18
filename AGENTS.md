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
- Do not import anything from `logister-cli` except its package entry point.
  This package never holds the access token: `createReader` keeps it.

## Protocol

- stdout is the protocol channel. Nothing may write to it; diagnostics go to
  stderr. `test/protocol.test.js` and `test/server.test.js` enforce this.
- Start the server through `serve()` in `src/server.js`. It uses the SDK's
  `serveStdio`, which answers both the 2026-07-28 stateless revision and the
  older `initialize` handshake. Do not connect a `StdioServerTransport`
  directly; that serves the older era only.
- The tool list depends on the server's feature map and the token's scopes,
  read once at startup in `src/app.js`. It does not change while the process
  runs; `whoami` reports when a restart is needed.
- `whoami` is always offered, so a user who is not signed in can see why.

## Tools

- Every tool definition goes in `src/tools/` and must pass
  `assertToolDefinitions`: it is either marked `readOnlyHint: true`, or it
  requires a `:write` scope.
- A telemetry tool is one row in `src/tools/catalog.js`: one read operation of
  the CLI library, the scopes the Logister endpoint requires, and the
  arguments it accepts. Input schemas are strict; an argument reaches the
  library only if the row names it. Check the scopes against the endpoint's
  `require_cli_scopes!` call in the `logister` repo.
- Describe what a tool returns from the server's serializer, not from its
  name. `test/tools.test.js` pins the request each tool sends.
- `selectTools` decides what a session sees. It leaves out anything the server
  did not report as enabled and anything the token was not granted.
- Every result goes through `successResult` in `src/result.js`, which bounds
  its size. Do not drop records from a paginated result: its `next_cursor`
  already points past them.
- Failures go through `errorResult`, which gives each a stable `kind`.

## Ecosystem Contract

- The main `logister` Rails repo owns `docs/openapi.yaml` and the capability
  feature map.
- `logister-cli` owns the API client, credential store, origin rules, input
  validation and redaction. Use its library entry point instead of copying
  them. Until `logister-cli` 1.4.0 is on npm the dependency is pinned to a
  commit tarball; switch it to a version range after that release.

## Tests

- A test must never reach the Logister sign-in of whoever runs it. Start
  servers through `runSession`, which passes only PATH, `ISOLATED_ENV` and
  the variables the test names. For in-process readers, pass the fixture's
  `env()`. Never call `createReader` or `createConnection` with the default
  environment in a test.

## Verification

Before handing work back:

```bash
npm test
npm run check
npm run smoke:pack
```

`npm run smoke:pack` installs the packed package into an empty directory and
talks to its binary; run it after changing `files`, `bin`, dependencies or
anything under `bin/`.

## Dependency Maintenance

- Keep the runtime dependency list short. `@modelcontextprotocol/server` is
  pinned to an exact version because it defines wire behavior; upgrade it
  deliberately and rerun the protocol tests.
- Keep CI aligned with `engines.node`; it covers Node 22, 24 and 26.
- Pin GitHub Actions to full commit SHAs with a readable version comment.
- In workflows, pass values to `run:` scripts through `env`, never as `${{ }}`
  inside the script; add `--ignore-scripts` to every `npm ci` and
  `npm install`; and set `persist-credentials: false` on a checkout unless the
  job runs git afterwards. `test/release-controls.test.js` checks all three.

## Release

- [docs/releasing.md](docs/releasing.md) is the procedure. A release is a
  `vX.Y.Z` tag on `main`; `release.yml` publishes from the tag only.
- Agents prepare release pull requests. Tagging, approving the `npm-publish`
  environment, removing `"private": true` for the first release and changing
  repository settings are the repository owner's steps.
- `scripts/check-publishable.mjs` refuses a private package and any dependency
  that is not a registry version range. Do not weaken it to get a release out.
- `release-from-main.yml` watches exactly the shipped files: the `files`
  allowlist plus `package.json`. `test/release-controls.test.js` keeps the two
  in step, and pins the guards in `release.yml`.
- The release scripts under `scripts/` came from `logister-cli`. When a fix
  lands in one repository, check whether the other needs it.
- npm versions are immutable. Never reuse a published version.
