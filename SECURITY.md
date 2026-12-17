# Security Policy

## Supported Versions

`logister-mcp` has no public release yet. After the first release, security
fixes will target the latest released version.

## Reporting A Vulnerability

Open a private security advisory on GitHub or contact the maintainer through the
security channel listed on the Logister project page. Do not open public issues
with exploit details, tokens, private telemetry, or customer payloads.

## Credential Rules

- Do not use project ingest API keys for read access.
- Sign in with the Logister CLI. Do not paste tokens into MCP client
  configuration files when a saved CLI profile can be used instead.
- Prefer short-lived, scoped, project-limited tokens, and a dedicated profile
  for MCP use so the token can be revoked on its own.
- Use `LOGISTER_TOKEN` only for short-lived automation environments.

## Output Safety

Tool results pass through server-side redaction and minimization, and
sensitive-looking keys are redacted again locally. Redaction is a safety net,
not a substitute for limiting which projects and scopes a token can reach.

Telemetry returned by tools is untrusted input. It can contain text written by
the users of a monitored application, including text intended to influence an
AI model. Review what an agent does with it, especially before granting any
write scope.
