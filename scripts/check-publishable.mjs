#!/usr/bin/env node
// Refuses to release a package that npm users could not install from the
// registry alone: one still marked private, or one with a dependency given as
// a URL, a git reference, a local path, an alias or a dist-tag instead of a
// version range.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const DEPENDENCY_FIELDS = ["dependencies", "optionalDependencies", "peerDependencies"];

export function publishabilityProblems(manifest) {
  const problems = [];
  if (manifest?.private === true) problems.push('package.json is marked "private": true');
  for (const field of DEPENDENCY_FIELDS) {
    for (const [name, spec] of Object.entries(manifest?.[field] || {})) {
      if (!isRegistryRange(spec)) problems.push(`${field}.${name} is not a registry version range: ${describe(spec)}`);
    }
  }
  return problems;
}

// URLs, git and GitHub references, local paths and aliases all contain ":" or
// "/". Dist-tags such as "latest", and "*", start with neither a digit nor a
// range operator.
export function isRegistryRange(spec) {
  if (typeof spec !== "string") return false;
  const value = spec.trim();
  if (!value || /[:/]/.test(value)) return false;
  return /^(?:[\^~]|[<>]=?|=)?\d/.test(value);
}

function describe(spec) {
  const value = typeof spec === "string" ? spec : JSON.stringify(spec);
  return value.length > 60 ? `${value.slice(0, 57)}...` : value;
}

function main() {
  const manifest = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
  const problems = publishabilityProblems(manifest);
  if (problems.length > 0) {
    process.stderr.write(`${manifest.name}@${manifest.version} cannot be published:\n${problems.map((problem) => `- ${problem}`).join("\n")}\n`);
    process.exitCode = 1;
    return;
  }
  process.stdout.write(`publishable ok ${manifest.name}@${manifest.version}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
