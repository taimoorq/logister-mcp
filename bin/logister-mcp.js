#!/usr/bin/env node
import { start } from "../src/app.js";

try {
  const handle = await start({ argv: process.argv.slice(2) });
  if (handle) {
    const shutdown = () => {
      handle.close().catch((error) => {
        process.stderr.write(`logister-mcp: shutdown failed: ${error?.message ?? error}\n`);
        process.exitCode = 1;
      });
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  }
} catch (error) {
  process.stderr.write(`logister-mcp: ${error?.message ?? error}\n`);
  process.exitCode = error?.exitCode ?? 1;
}
