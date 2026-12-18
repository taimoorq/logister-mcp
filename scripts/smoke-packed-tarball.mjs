#!/usr/bin/env node
// Packs the package (or takes an already packed tarball), installs it into an
// empty directory the way a user would, and talks to the installed binary over
// stdio. This catches a file missing from the "files" allowlist, a dependency
// that does not install, and a binary that does not start.
//
//   node scripts/smoke-packed-tarball.mjs [path/to/logister-mcp-X.Y.Z.tgz]
import { execFile as execFileCallback, spawn } from "node:child_process";
import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";

const execFile = promisify(execFileCallback);
const STEP_TIMEOUT_MS = 10_000;
const temp = await mkdtemp(join(tmpdir(), "logister-mcp-pack-smoke-"));

try {
  const packageJson = JSON.parse(await readFile("package.json", "utf8"));
  let tarball;
  if (process.argv[2]) {
    tarball = resolve(process.argv[2]);
  } else {
    const packed = await execFile("npm", ["pack", "--json", "--ignore-scripts", "--pack-destination", temp], { cwd: process.cwd() });
    tarball = join(temp, JSON.parse(packed.stdout)[0].filename);
  }
  const installRoot = join(temp, "install");
  await execFile("npm", ["install", "--prefix", installRoot, "--ignore-scripts", "--no-audit", "--no-fund", tarball]);

  const installed = join(installRoot, "node_modules", packageJson.name);
  for (const shipped of ["README.md", "CHANGELOG.md", "LICENSE", "SECURITY.md"]) {
    await access(join(installed, shipped));
  }
  for (const unshipped of ["test", "scripts", ".github", "AGENTS.md"]) {
    if (await exists(join(installed, unshipped))) throw new Error(`packed tarball ships ${unshipped}, which is not a runtime file`);
  }

  const session = await talk(installRoot, [
    { jsonrpc: "2.0", id: "init", method: "initialize", params: { protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "logister-mcp-pack-smoke", version: "0.0.0" } } },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: "tools", method: "tools/list" },
    { jsonrpc: "2.0", id: "who", method: "tools/call", params: { name: "whoami", arguments: {} } }
  ]);

  const serverInfo = session.responses.get("init")?.result?.serverInfo;
  if (serverInfo?.name !== packageJson.name || serverInfo?.version !== packageJson.version) {
    throw new Error(`packed server identifies as ${serverInfo?.name}@${serverInfo?.version}, expected ${packageJson.name}@${packageJson.version}`);
  }
  const tools = session.responses.get("tools")?.result?.tools;
  if (!Array.isArray(tools) || !tools.some((tool) => tool.name === "whoami")) throw new Error("packed server does not offer whoami");
  const who = session.responses.get("who")?.result?.structuredContent;
  if (who?.connected !== false || !String(who?.problem || "").startsWith("No Logister server is configured")) {
    throw new Error("packed server did not report that no Logister server is configured");
  }
  if (session.strayLines.length > 0) throw new Error("packed server wrote something other than protocol messages to stdout");
  if (session.exit.code !== 0) throw new Error(`packed server exited with code ${session.exit.code} (signal ${session.exit.signal})`);

  process.stdout.write(`Packed tarball smoke passed for ${packageJson.name}@${packageJson.version}.\n`);
} finally {
  await rm(temp, { recursive: true, force: true });
}

async function exists(path) {
  return access(path).then(() => true, () => false);
}

// Starts the installed binary with no Logister sign-in in reach: a config path
// that does not exist, no Keychain, and none of the caller's LOGISTER_*
// variables. Sends each message, waits for the answer to every one that has an
// id, then closes stdin and waits for the exit.
async function talk(installRoot, messages) {
  const posixBinary = join(installRoot, "node_modules", ".bin", "logister-mcp");
  const script = join(installRoot, "node_modules", "logister-mcp", "bin", "logister-mcp.js");
  // The .bin shim is a shell script on Windows; run the script through node there.
  const [command, args] = process.platform === "win32" ? [process.execPath, [script]] : [posixBinary, []];
  const env = {
    PATH: process.env.PATH,
    LOGISTER_CONFIG: join(installRoot, "no-such-dir", "config.json"),
    LOGISTER_DISABLE_KEYCHAIN: "1"
  };
  const child = spawn(command, args, { env, stdio: ["pipe", "pipe", "pipe"] });
  const responses = new Map();
  const waiters = new Map();
  const strayLines = [];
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
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        strayLines.push(line);
        continue;
      }
      if (message?.jsonrpc !== "2.0") {
        strayLines.push(line);
        continue;
      }
      if (message.id === undefined) continue;
      responses.set(message.id, message);
      waiters.get(message.id)?.();
    }
  });

  const exited = new Promise((resolveExit, rejectExit) => {
    child.on("error", rejectExit);
    child.on("exit", (code, signal) => resolveExit({ code, signal }));
  });

  try {
    for (const message of messages) {
      child.stdin.write(`${JSON.stringify(message)}\n`);
      if (message.id === undefined || responses.has(message.id)) continue;
      await within(
        new Promise((resolveResponse) => waiters.set(message.id, resolveResponse)),
        `no response to ${message.method}`
      );
    }
    child.stdin.end();
    const exit = await within(exited, "the server did not exit after stdin closed");
    return { responses, strayLines, exit, stderr };
  } catch (error) {
    child.kill("SIGKILL");
    throw new Error(`${error.message}${stderr ? `\nserver stderr:\n${stderr}` : ""}`);
  }
}

function within(promise, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), STEP_TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
