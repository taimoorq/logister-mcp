# Releasing

A release is one immutable `vX.Y.Z` tag on `main`. Pushing the tag runs
`release.yml`, which publishes the exact tested tarball to npm and then creates
the GitHub release. Nothing is published from a branch, and merging a version
bump publishes nothing by itself.

## What each workflow does

| Workflow | Runs on | Does |
| --- | --- | --- |
| `ci.yml` | pull requests and pushes to `main` | Safety scan, audit, version check and tests on Node 22, 24 and 26. On Node 24 it also packs the package, installs it into an empty directory and talks to the installed binary. |
| `release-from-main.yml` | after CI succeeds on `main` | Read-only preflight. Says whether the version on `main` is ready to tag, and fails if shipped files changed after the last tag without a version bump. Quiet while the version is the `0.0.0` placeholder. |
| `release.yml` | a pushed `v*` tag, or a manual run naming an existing tag | Checks the tag, publishes to npm with provenance, verifies the published bytes, then creates the GitHub release. |
| `upstream-release-impact.yml` | a dispatch from the `logister` repository | Compares this repository with the Logister release set that lists it, and opens or closes a readiness issue. |

## One-time setup (repository owner)

1. **Public repository.** npm provenance and Logister's release reconciliation
   both need the repository to be public.
2. **npm package and trusted publisher.** npm configures a trusted publisher in
   the settings of a package that already exists, so the name has to be
   published once by hand before the workflow can publish. After that, add
   GitHub Actions as a trusted publisher for this repository, workflow file
   `release.yml` and environment `npm-publish`.
3. **GitHub environment.** Create the `npm-publish` environment with a required
   reviewer, so every publish waits for an approval.
4. **Repository variable.** Set `PUBLISH_NPM` to `true`. Without it the publish
   and GitHub release jobs are skipped.
5. **Branch and tag protection.** Protect `main` (review and CI required) and
   restrict who can create `v*` tags.

A token can stand in for trusted publishing: set the variable `NPM_AUTH_MODE`
to `token` and add an `NPM_TOKEN` secret to the `npm-publish` environment.

## Preparing a version

In one pull request:

1. Depend on a published `logister-cli` version range. A dependency given as a
   URL, a git reference or a local path cannot be released.
2. Remove `"private": true` from `package.json` if it is still there.
3. Set the version in `package.json` and `package-lock.json`.
4. Move the changelog notes under a `## vX.Y.Z - YYYY-MM-DD` heading.

Check it before asking for review:

```bash
npm run check
npm run check:publishable
npm run smoke:pack
```

## Publishing

1. Merge the pull request. Wait for CI and the preflight on `main`.
2. If Logister lists this package in a backend release set, wait for that
   release's gate.
3. Tag the reviewed `main` commit `vX.Y.Z` and push the tag.
4. Approve the `npm-publish` environment when the workflow asks.

The workflow refuses to continue when the tag is not on `main`, the tag and the
package version differ, the package is private, a dependency is not a registry
range, the release would move an npm dist-tag backward, or the tarball on npm
is not byte-for-byte the one it tested. A stable version goes to the `latest`
dist-tag and a prerelease to `next`.

## Recovering a failed release

Run `release.yml` by hand with the existing tag. It publishes only what is
missing: a version already on npm is verified instead of republished, and an
existing GitHub release is completed and checked. npm versions are immutable,
so a wrong release is fixed by a new version, never by reusing a number.
