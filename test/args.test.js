import test from "node:test";
import assert from "node:assert/strict";
import { HELP, parseArgs } from "../src/args.js";

test("no arguments means serve with the saved profile", () => {
  assert.deepEqual(parseArgs([]), { action: "serve", options: {} });
});

test("reads profile, project and host in either form", () => {
  assert.deepEqual(parseArgs(["--profile", "work", "--project=api", "--host", "https://logister.example"]), {
    action: "serve",
    options: { profile: "work", project: "api", host: "https://logister.example" }
  });
});

test("help and version win over other arguments", () => {
  assert.equal(parseArgs(["--help"]).action, "help");
  assert.equal(parseArgs(["-h"]).action, "help");
  assert.equal(parseArgs(["--project", "api", "--version"]).action, "version");
});

test("rejects anything else, including a token", () => {
  for (const argv of [["--token", "x"], ["--token=x"], ["--no-redact"], ["serve"], ["--profile"], ["--profile", ""], ["--profile", "--project"], ["--project=a", "--project=b"], ["--allow-insecure-http"]]) {
    assert.throws(() => parseArgs(argv), (error) => error.exitCode === 2, JSON.stringify(argv));
  }
});

test("help names every option and the sign-in command", () => {
  for (const expected of ["--profile", "--project", "--host", "--version", "logister auth login", "LOGISTER_MCP_MAX_RESULT_BYTES"]) {
    assert.ok(HELP.includes(expected), expected);
  }
  assert.equal(/--token\b/.test(HELP), false);
});
