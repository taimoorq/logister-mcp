import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { verifyReleaseRef } from "../scripts/check-release-ref.mjs";
import { verifyReleaseChannelOrder, verifyStableReleaseOrder } from "../scripts/check-release-channel.mjs";
import { releaseMetadataForVersion } from "../scripts/release-metadata.mjs";
import { inspectNpmReleaseState, parseExactChecksum } from "../scripts/check-npm-release-state.mjs";
import { isRegistryRange, publishabilityProblems } from "../scripts/check-publishable.mjs";
import { extractReleaseNotes } from "../scripts/extract-release-notes.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const WORKFLOWS = join(ROOT, ".github", "workflows");
const manifest = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));

function workflow(name) {
  return readFileSync(join(WORKFLOWS, name), "utf8");
}

test("stable releases publish to npm latest and prereleases to npm next", () => {
  assert.deepEqual(releaseMetadataForVersion("1.2.3"), { version: "1.2.3", is_prerelease: "false", npm_dist_tag: "latest" });
  assert.deepEqual(releaseMetadataForVersion("1.2.3-rc.1"), { version: "1.2.3-rc.1", is_prerelease: "true", npm_dist_tag: "next" });
  assert.deepEqual(releaseMetadataForVersion("1.2.3+build.4"), { version: "1.2.3+build.4", is_prerelease: "false", npm_dist_tag: "latest" });
  assert.throws(() => releaseMetadataForVersion("v1.2.3"), /strict SemVer/);
});

test("a release cannot move an npm dist-tag backward", () => {
  assert.deepEqual(
    verifyStableReleaseOrder({ releaseVersion: "1.0.0", currentLatest: "0.1.2" }),
    { releaseVersion: "1.0.0", currentLatest: "0.1.2" }
  );
  assert.throws(
    () => verifyStableReleaseOrder({ releaseVersion: "1.9.9", currentLatest: "2.0.0" }),
    /Refusing to move npm latest backward/
  );
  assert.throws(
    () => verifyReleaseChannelOrder({ releaseVersion: "1.0.0-rc.9", currentVersion: "1.1.0-rc.1", channel: "next" }),
    /Refusing to move npm next backward/
  );
});

test("the first release of a dist-tag is allowed only when the caller says the tag is missing", () => {
  assert.deepEqual(
    verifyReleaseChannelOrder({ releaseVersion: "0.1.0", currentVersion: "", channel: "latest", allowMissing: true }),
    { releaseVersion: "0.1.0", currentVersion: null, channel: "latest", firstRelease: true }
  );
  assert.throws(
    () => verifyReleaseChannelOrder({ releaseVersion: "0.1.0", currentVersion: "", channel: "latest", allowMissing: false }),
    /Current npm latest version must be strict SemVer/
  );
  // The placeholder that reserved the package name counts as a published version.
  assert.equal(
    verifyReleaseChannelOrder({ releaseVersion: "0.1.0", currentVersion: "0.0.0", channel: "latest", allowMissing: false }).firstRelease,
    false
  );
});

test("a rerun publishes only when the version is absent and otherwise requires the exact bytes and dist-tag", async () => {
  const directory = mkdtempSync(join(tmpdir(), "logister-mcp-npm-state-"));
  const tarball = join(directory, "logister-mcp-1.0.0.tgz");
  const checksumFile = join(directory, "checksums.txt");
  const bytes = Buffer.from("canonical tarball bytes");
  const hash = createHash("sha256").update(bytes).digest("hex");
  writeFileSync(tarball, bytes);
  writeFileSync(checksumFile, `${hash}  logister-mcp-1.0.0.tgz\n`);
  const notFound = async () => new Response("{}", { status: 404, headers: { "content-type": "application/json" } });
  const versionMetadata = { version: "1.0.0", dist: { tarball: "https://registry.npmjs.org/logister-mcp/-/logister-mcp-1.0.0.tgz" } };

  try {
    const absent = await inspectNpmReleaseState({ version: "1.0.0", tarball, checksumFile, distTag: "latest", fetchImpl: notFound });
    assert.equal(absent.publishRequired, true);
    await assert.rejects(
      () => inspectNpmReleaseState({ version: "1.0.0", tarball, checksumFile, distTag: "latest", requirePublished: true, fetchImpl: notFound }),
      /logister-mcp@1\.0\.0 is not published yet/
    );

    const requested = [];
    const published = async (url) => {
      requested.push(url.pathname);
      if (url.pathname === "/logister-mcp/1.0.0") return jsonResponse(versionMetadata);
      if (url.pathname.endsWith("logister-mcp-1.0.0.tgz")) return new Response(bytes);
      if (url.pathname === "/-/package/logister-mcp/dist-tags") return jsonResponse({ latest: "1.0.0" });
      throw new Error(`unexpected URL ${url}`);
    };
    const existing = await inspectNpmReleaseState({ version: "1.0.0", tarball, checksumFile, distTag: "latest", fetchImpl: published });
    assert.equal(existing.publishRequired, false);
    assert.equal(existing.sha256, hash);
    assert.equal(requested.some((path) => path.includes("logister-cli")), false);

    await assert.rejects(
      () => inspectNpmReleaseState({
        version: "1.0.0", tarball, checksumFile, distTag: "latest",
        fetchImpl: async (url) => (url.pathname === "/logister-mcp/1.0.0" ? jsonResponse(versionMetadata) : new Response("different bytes"))
      }),
      /Published npm tarball SHA256 mismatch/
    );
    await assert.rejects(
      () => inspectNpmReleaseState({
        version: "1.0.0", tarball, checksumFile, distTag: "latest",
        fetchImpl: async (url) => (url.pathname.endsWith("/dist-tags") ? jsonResponse({ latest: "0.9.0" }) : published(url))
      }),
      /npm latest points to 0\.9\.0, expected 1\.0\.0/
    );
    await assert.rejects(
      () => inspectNpmReleaseState({ version: "1.0.0", tarball: join(directory, "other-1.0.0.tgz"), checksumFile, distTag: "latest", fetchImpl: notFound }),
      /Expected exact release tarball logister-mcp-1\.0\.0\.tgz/
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("checksums.txt is one exact lowercase line for the release tarball", () => {
  const hash = "a".repeat(64);
  assert.equal(parseExactChecksum(`${hash}  logister-mcp-1.0.0.tgz\n`, "logister-mcp-1.0.0.tgz"), hash);
  assert.throws(() => parseExactChecksum(`${hash}  other.tgz\n`, "logister-mcp-1.0.0.tgz"), /one lowercase SHA256 line/);
  assert.throws(() => parseExactChecksum(`${hash}  a.tgz\n${hash}  b.tgz\n`, "a.tgz"), /exactly one non-empty checksum line/);
  assert.throws(() => parseExactChecksum(`${hash.toUpperCase()}  a.tgz\n`, "a.tgz"), /one lowercase SHA256 line/);
});

test("release refs must be reachable from protected main", () => {
  const repository = mkdtempSync(join(tmpdir(), "logister-mcp-release-ref-"));
  try {
    git(repository, "init", "-b", "main");
    git(repository, "config", "user.name", "Release Test");
    git(repository, "config", "user.email", "release-test@example.invalid");
    writeFileSync(join(repository, "fixture.txt"), "reviewed\n", "utf8");
    git(repository, "add", "fixture.txt");
    git(repository, "commit", "-m", "Reviewed release");
    git(repository, "tag", "v1.0.0");

    const result = verifyReleaseRef({ tagRef: "refs/tags/v1.0.0", expectedTag: "v1.0.0", mainRef: "main", cwd: repository });
    assert.equal(result.tagCommit, result.mainCommit);

    git(repository, "checkout", "-b", "side", "refs/tags/v1.0.0");
    writeFileSync(join(repository, "side.txt"), "unmerged\n", "utf8");
    git(repository, "add", "side.txt");
    git(repository, "commit", "-m", "Unmerged release");
    git(repository, "tag", "v1.0.1");

    assert.throws(
      () => verifyReleaseRef({ tagRef: "refs/tags/v1.0.1", expectedTag: "v1.0.1", mainRef: "main", cwd: repository }),
      /not reachable from protected main/
    );
    assert.throws(
      () => verifyReleaseRef({ tagRef: "refs/tags/v1.0.0", expectedTag: "v1.0.0-wrong", mainRef: "main", cwd: repository }),
      /Release ref must be refs\/tags\/v1\.0\.0-wrong/
    );
    assert.throws(
      () => verifyReleaseRef({ tagRef: "refs/heads/main", expectedTag: "v1.0.0", mainRef: "main", cwd: repository }),
      /must be a v\* tag ref/
    );
  } finally {
    rmSync(repository, { recursive: true, force: true });
  }
});

test("a package marked private, or with a dependency that is not a registry range, is not publishable", () => {
  const ready = { name: "logister-mcp", version: "0.1.0", dependencies: { "logister-cli": "^1.4.0", zod: "^4.2.0", "@modelcontextprotocol/server": "2.5.0" } };
  assert.deepEqual(publishabilityProblems(ready), []);

  assert.deepEqual(publishabilityProblems({ ...ready, private: true }), ['package.json is marked "private": true']);

  const tarballUrl = "https://codeload.github.com/example/example/tar.gz/0123456789abcdef0123456789abcdef01234567";
  const problems = publishabilityProblems({ ...ready, dependencies: { ...ready.dependencies, "logister-cli": tarballUrl } });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^dependencies\.logister-cli is not a registry version range: https:\/\/codeload/);
  // A long specifier is shortened so the message stays readable.
  assert.ok(problems[0].length < 130);

  assert.deepEqual(
    publishabilityProblems({ ...ready, peerDependencies: { other: "github:example/other" }, optionalDependencies: { extra: "latest" } }),
    ["optionalDependencies.extra is not a registry version range: latest", "peerDependencies.other is not a registry version range: github:example/other"]
  );
});

test("only version ranges count as registry dependencies", () => {
  for (const spec of ["1.2.3", "^1.4.0", "~1.2", ">=1.4.0 <2", "=2.5.0", "1.x", "<3"]) {
    assert.equal(isRegistryRange(spec), true, spec);
  }
  for (const spec of ["", "*", "latest", "next", "file:../logister-cli", "link:../x", "workspace:*", "npm:other@1.0.0", "example/repo", "git+https://example.invalid/x.git", "https://example.invalid/x.tgz", undefined, null, 1]) {
    assert.equal(isRegistryRange(spec), false, String(spec));
  }
});

test("release notes are the changelog section of the tag", () => {
  const changelog = "# Changelog\n\n## v0.2.0 - 2027-01-02\n\n- Second.\n\n## v0.1.0 - 2027-01-01\n\n- First.\n- Also first.\n";
  assert.equal(extractReleaseNotes(changelog, "v0.1.0"), "- First.\n- Also first.\n");
  assert.equal(extractReleaseNotes(changelog, "v0.2.0"), "- Second.\n");
  assert.equal(extractReleaseNotes(changelog, "v9.9.9"), "Release v9.9.9\n");
  // A version that is a prefix of another must not match the longer one.
  assert.equal(extractReleaseNotes("## v0.1.01\n\n- Other.\n", "v0.1.0"), "Release v0.1.0\n");
});

test("the version check accepts the checked-in manifest and lock file", () => {
  const result = spawnSync(process.execPath, [join(ROOT, "scripts", "check-version.mjs")], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, `version ok ${manifest.version}\n`);
});

test("the package ships runtime files only, through the files allowlist", () => {
  assert.deepEqual(manifest.files.filter((entry) => ["scripts/", "docs/", "test/", ".github/"].includes(entry)), []);
  assert.ok(manifest.files.includes("bin/") && manifest.files.includes("src/"));
  assert.equal(existsSync(join(ROOT, ".npmignore")), false);
});

test("the release workflow applies the ref, publishability, dist-tag and exact-bytes guards", () => {
  const release = workflow("release.yml");
  const finalPublish = release.lastIndexOf("npm publish");
  const registryVerification = release.indexOf("name: Verify published npm bytes and dist-tag");
  const githubRelease = release.indexOf("github-release:");

  assert.match(release, /on:\s+push:\s+tags:\s+- "v\*"/s);
  assert.match(release, /ref: \$\{\{ github\.event_name == 'workflow_dispatch' && inputs\.tag \|\| github\.ref \}\}/);
  assert.match(release, /node scripts\/check-release-ref\.mjs/);
  assert.match(release, /npm run check:version -- --tag-required/);
  assert.match(release, /node scripts\/check-publishable\.mjs/);
  assert.ok(release.indexOf("node scripts/check-publishable.mjs") < release.indexOf("npm pack"));
  assert.match(release, /npm run smoke:pack -- "\.\/\$\{tarball\}"/);
  assert.match(release, /node scripts\/check-release-channel\.mjs/);
  assert.match(release, /node scripts\/check-npm-release-state\.mjs/);
  assert.match(release, /steps\.npm_state\.outputs\.publish_required == 'true'/);
  assert.equal((release.match(/npm publish "\.\/artifacts\/logister-mcp-\$\{RELEASE_VERSION\}\.tgz"/g) || []).length, 2);
  assert.equal((release.match(/--provenance/g) || []).length, 2);
  assert.ok(finalPublish >= 0 && finalPublish < registryVerification);
  assert.ok(registryVerification < githubRelease);
  assert.match(release, /environment: npm-publish/);
  assert.match(release, /if: \$\{\{ vars\.PUBLISH_NPM == 'true' \}\}/);
  assert.match(release, /concurrency:\s+group: release\s+cancel-in-progress: false/s);
  assert.match(release, /diff -u "\$expected_assets" "\$actual_assets"/);
  assert.match(release, /cmp "artifacts\/\$\{asset_name\}" "\$\{downloads\}\/\$\{asset_name\}"/);
  // Nothing from the CLI's package-manager distribution belongs here.
  assert.doesNotMatch(release, /logister-cli|homebrew|scoop|contract/i);
});

test("the preflight from main publishes nothing and watches exactly the shipped files", () => {
  const preflight = workflow("release-from-main.yml");
  const watched = /git diff --quiet "\$tagged_sha" "[^"]+" -- ([^;]+); then/.exec(preflight)?.[1].split(" ");
  const shipped = [...manifest.files.map((entry) => entry.replace(/\/$/, "")), "package.json"];

  assert.deepEqual([...watched].sort(), [...shipped].sort());
  assert.match(preflight, /github\.event\.workflow_run\.conclusion == 'success'/);
  assert.match(preflight, /workflow_run\.event == 'push'/);
  assert.match(preflight, /placeholder version 0\.0\.0/);
  assert.match(preflight, /contents: read/);
  assert.doesNotMatch(preflight, /git tag -a|git push|gh workflow run|npm publish/);
});

test("upstream release impact is validated by the shared public workflow", () => {
  const impact = workflow("upstream-release-impact.yml");
  assert.match(impact, /types: \[logister-release-impact\]/);
  assert.match(impact, /uses: taimoorq\/logister\/\.github\/workflows\/addon-impact-check\.yml@[a-f0-9]{40} # /);
  assert.match(impact, /release_set_sha256:/);
});

test("every action and reusable workflow is pinned to a full commit SHA", () => {
  for (const name of readdirSync(WORKFLOWS)) {
    const uses = workflow(name).split("\n").filter((line) => /^\s*-?\s*uses:/.test(line));
    for (const line of uses) {
      assert.match(line, /@[a-f0-9]{40}(\s+#\s+\S.*)$/, `${name}: ${line.trim()}`);
    }
  }
});

test("workflows pass values to scripts through the environment, never by expansion", () => {
  for (const name of readdirSync(WORKFLOWS)) {
    for (const script of runScripts(workflow(name))) {
      assert.doesNotMatch(script.text, /\$\{\{/, `${name} line ${script.line}: use an env entry instead`);
    }
  }
});

test("workflow installs skip dependency lifecycle scripts", () => {
  let installs = 0;
  for (const name of readdirSync(WORKFLOWS)) {
    for (const script of runScripts(workflow(name))) {
      for (const command of script.text.split("\n").filter((line) => /\bnpm (ci|install|i)\b/.test(line))) {
        installs += 1;
        assert.match(command, /--ignore-scripts/, `${name} line ${script.line}: ${command.trim()}`);
      }
    }
  }
  assert.ok(installs >= 3);
});

test("a checkout keeps its token only in a job that runs git afterwards", () => {
  let checkouts = 0;
  for (const name of readdirSync(WORKFLOWS)) {
    for (const job of workflowJobs(workflow(name))) {
      if (!/uses: actions\/checkout@/.test(job.text)) continue;
      checkouts += 1;
      const keepsToken = !/persist-credentials: false/.test(job.text);
      const runsGit = runScripts(job.text).some((script) => /\bgit (fetch|ls-remote|pull|push)\b/.test(script.text));
      assert.equal(keepsToken, runsGit, `${name} job ${job.name}`);
    }
  }
  assert.ok(checkouts >= 5);
});

// The `run:` scripts of a workflow, single-line or block, with their first line number.
function runScripts(text) {
  const lines = text.split("\n");
  const scripts = [];
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(lines[index]);
    if (!match) continue;
    const keyIndent = lines[index].indexOf("run:");
    if (!/^[|>][-+]?\s*$/.test(match[2])) {
      scripts.push({ line: index + 1, text: match[2] });
      continue;
    }
    const body = [];
    while (index + 1 < lines.length && (lines[index + 1].trim() === "" || lines[index + 1].search(/\S/) > keyIndent)) {
      index += 1;
      body.push(lines[index]);
    }
    scripts.push({ line: index + 1 - body.length, text: body.join("\n") });
  }
  return scripts;
}

// The jobs of a workflow, each with its name and its own text.
function workflowJobs(text) {
  const body = text.slice(text.search(/^jobs:\s*$/m));
  const headers = [...body.matchAll(/^ {2}([A-Za-z0-9_-]+):\s*$/gm)];
  return headers.map((header, position) => ({
    name: header[1],
    text: body.slice(header.index, headers[position + 1]?.index ?? body.length)
  }));
}

function git(cwd, ...args) {
  execFileSync("git", args, { cwd, stdio: "ignore" });
}

function jsonResponse(value) {
  return new Response(JSON.stringify(value), { headers: { "content-type": "application/json" } });
}
