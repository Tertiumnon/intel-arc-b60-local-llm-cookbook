#!/usr/bin/env bun
import { REPO_OF_ENGINE, XENITHIUM_BRANCH, XENITHIUM_DIR } from "../engine--update/engine--update.constants";
import { checkoutTag, latestRelease } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:xenithium                              move the checkout to the newest release tag
//   bun run update:engine:xenithium -- --tag=v0.2.0              move to one specific tag
//   bun run update:engine:xenithium -- --ref=96                  move to the head commit of pull request 96
//   bun run update:engine:xenithium -- --ref=<tag|branch|sha>    move to any commit origin resolves
//
// Xenithium has no prebuilt binary: an image tag only changes when you rebuild the 4.13 GB Docker
// image, which upstream expects to be throttled (XEN_BUILD_JOBS) and which needs
// scripts/xenithium.build-jobs.patch applied to the checkout first. So this command moves the source
// and prints the build commands instead of running them; see content/setup.md section 8.
//
// --ref moves the checkout to pre-release work the release feed cannot name: a pull request head is
// fetched from the base repository as refs/pull/N/head, so a fork branch (the Muse Glimmer port,
// Niluthon/Xenithium#96) still travels through this command instead of a hand-typed SSH sequence.

const host = sshHost();
const requestedTag = Bun.argv.find((argument) => argument.startsWith("--tag="))?.slice("--tag=".length);
const requestedRef = Bun.argv.find((argument) => argument.startsWith("--ref="))?.slice("--ref=".length);

const currentTag = async (): Promise<string> => requireSuccess(host, await runScript(host, `git -C ${XENITHIUM_DIR} describe --tags`)).trim().replace(/^v/, "");

const targetTag = async (): Promise<string> => {
  if (requestedTag) return requestedTag.replace(/^v/, "");
  const release = await latestRelease(REPO_OF_ENGINE.xenithium);
  return release.tag_name.replace(/^v/, "");
};

/** A bare number or #N names a GitHub pull request; anything else is a tag, branch or commit of origin. */
const pullNumberOf = (ref: string): number | null => {
  const match = /^#?([0-9]+)$/.exec(ref);
  return match === null ? null : Number(match[1]);
};

/** Move the checkout, detached, to any commit origin can resolve, and read back what it landed on. */
const checkoutRef = async (ref: string): Promise<string> => {
  const pull = pullNumberOf(ref);
  // The pull head comes through the base repository - origin is the base repository - so no second remote is
  // needed. A plain ref resolves locally first, then on origin/<ref>, so a branch nobody checked out locally
  // still moves. The commit read-back is its own call: runScript puts stderr after stdout, and git writes
  // its checkout messages to stderr.
  const script = [
    "set -euo pipefail",
    `cd ${XENITHIUM_DIR}`,
    pull === null ? "git fetch --tags origin" : `git fetch origin refs/pull/${pull}/head`,
    pull === null
      ? [
          `resolved=$(git rev-parse -q --verify "${ref}^{commit}" 2>/dev/null || git rev-parse -q --verify "origin/${ref}^{commit}" 2>/dev/null) ||`,
          `{ echo "No commit ${ref} resolves to on origin; look for it with: git -C ${XENITHIUM_DIR} ls-remote origin | grep ${ref}" >&2; exit 3; }`,
        ].join(" ")
      : `resolved=$(git rev-parse -q --verify FETCH_HEAD) || { echo "Pull request ${pull} has no head on origin; check the number" >&2; exit 3; }`,
    `git checkout --detach "$resolved"`,
  ].join("\n");
  requireSuccess(host, await runScript(host, script));
  return requireSuccess(host, await runScript(host, `git -C ${XENITHIUM_DIR} log -1 --format="%h %s"`)).trim();
};

const buildSteps = (): string =>
  [
    "",
    "Rebuild the engine image when you want to serve it (about nine minutes with the throttled jobs):",
    `  ssh <host> 'cd ${XENITHIUM_DIR} && git apply --check /tmp/xenithium.build-jobs.patch 2>/dev/null && git apply /tmp/xenithium.build-jobs.patch || echo "build-jobs patch already in the working tree"'`,
    `  ssh <host> 'cd ${XENITHIUM_DIR} && XEN_BUILD_JOBS=6 scripts/docker.sh build'`,
    `Then switch with: bun run switch:coding -- --service=xenithium. Upstream branch for comparison: origin/${XENITHIUM_BRANCH}.`,
  ].join("\n");

await cli(async () => {
  if (requestedTag !== undefined && requestedRef !== undefined) throw new Error("Pass either --tag= or --ref=, not both");
  if (requestedRef !== undefined) {
    if (requestedRef.length === 0) throw new Error("--ref= needs a value: a pull request number, a tag, a branch or a commit");
    const landed = await checkoutRef(requestedRef);
    console.log(`Xenithium checkout moved to --ref=${requestedRef}: ${landed}`);
    console.log(buildSteps());
    return;
  }
  const target = await targetTag();
  const installed = await currentTag();
  if (installed === target) console.log(`Xenithium is already at v${target}; nothing to do.`);
  else {
    console.log(`Xenithium v${installed} -> v${target}`);
    await checkoutTag(host, XENITHIUM_DIR, `v${target}`);
  }
  console.log(buildSteps());
});