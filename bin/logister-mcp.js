#!/usr/bin/env node
import { serve } from "../src/server.js";
import { TOOLS } from "../src/tools/index.js";

const handle = serve({ tools: TOOLS });

const shutdown = () => {
  handle.close().catch((error) => {
    process.stderr.write(`logister-mcp: shutdown failed: ${error?.message ?? error}\n`);
    process.exitCode = 1;
  });
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
