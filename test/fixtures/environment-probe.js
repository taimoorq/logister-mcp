// Answers any request with what it can see of its own environment, so a test
// can check what the session helper lets through to a server it starts.
import { createInterface } from "node:readline";

const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.id === undefined) return;
  const result = {
    names: Object.keys(process.env).sort(),
    logister_config: process.env.LOGISTER_CONFIG ?? null,
    keychain_disabled: process.env.LOGISTER_DISABLE_KEYCHAIN ?? null
  };
  process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id: message.id, result })}\n`);
});
