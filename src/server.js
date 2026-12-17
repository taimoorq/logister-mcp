import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { assertToolDefinitions } from "./tools/select.js";
import { packageInfo } from "./version.js";

export function buildServer({ tools = [] } = {}) {
  assertToolDefinitions(tools);
  const server = new McpServer({ name: packageInfo.name, version: packageInfo.version });
  for (const tool of tools) server.registerTool(tool.name, tool.config, tool.handler);
  return server;
}

// serveStdio answers both protocol eras from one process: clients that open
// with `initialize` (2025-11-25 and earlier) and stateless clients on
// 2026-07-28. Connecting a server through StdioServerTransport directly would
// serve the older era only.
//
// stdout is the protocol channel. Nothing in this package may write to it;
// diagnostics go to stderr.
export function serve({ tools = [] } = {}) {
  return serveStdio(() => buildServer({ tools }));
}
