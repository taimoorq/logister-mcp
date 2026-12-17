import { spawn } from "node:child_process";

const RESPONSE_TIMEOUT_MS = 5_000;
const EXIT_TIMEOUT_MS = 5_000;

const CLIENT_INFO = Object.freeze({ name: "logister-mcp-tests", version: "0.0.0" });

// Opening messages for a client that uses the initialize handshake
// (protocol revisions 2025-11-25 and earlier).
export function handshake(protocolVersion) {
  return [
    { jsonrpc: "2.0", id: "init", method: "initialize", params: { protocolVersion, capabilities: {}, clientInfo: CLIENT_INFO } },
    { jsonrpc: "2.0", method: "notifications/initialized" }
  ];
}

// Per-request metadata for a stateless client (protocol revision 2026-07-28).
export function statelessMeta(protocolVersion = "2026-07-28") {
  return {
    "io.modelcontextprotocol/protocolVersion": protocolVersion,
    "io.modelcontextprotocol/clientCapabilities": {},
    "io.modelcontextprotocol/clientInfo": CLIENT_INFO
  };
}

// Runs a server script, sends each message in order, waits for the response to
// every message that has an id, then closes stdin and waits for the exit.
export async function runSession(script, messages, { env = {} } = {}) {
  const child = spawn(process.execPath, [script], { env: { ...process.env, ...env }, stdio: ["pipe", "pipe", "pipe"] });
  const lines = [];
  const responses = new Map();
  const waiters = new Map();
  let buffer = "";
  let stderr = "";

  child.stderr.setEncoding("utf8").on("data", (chunk) => (stderr += chunk));
  child.stdout.setEncoding("utf8").on("data", (chunk) => {
    buffer += chunk;
    let newline;
    while ((newline = buffer.indexOf("\n")) !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      if (!line) continue;
      lines.push(line);
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      if (message.id === undefined) continue;
      responses.set(message.id, message);
      waiters.get(message.id)?.();
    }
  });

  const exited = new Promise((resolve) => child.once("exit", (code, signal) => resolve({ code, signal })));

  try {
    for (const message of messages) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
      if (message.id === undefined || responses.has(message.id)) continue;
      await withTimeout(
        new Promise((resolve) => waiters.set(message.id, resolve)),
        RESPONSE_TIMEOUT_MS,
        () => `No response to ${message.method} (id ${message.id}). stderr: ${stderr || "(empty)"}`
      );
    }
    child.stdin.end();
    const exit = await withTimeout(exited, EXIT_TIMEOUT_MS, () => "Server did not exit after stdin closed");
    return { responses, lines, stderr, exit };
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
  }
}

async function withTimeout(promise, milliseconds, describe) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(describe())), milliseconds);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}
