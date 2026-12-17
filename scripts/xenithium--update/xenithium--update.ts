#!/usr/bin/env bun
import { REPO_OF_ENGINE, XENITHIUM_BRANCH, XENITHIUM_DIR } from "../engine--update/engine--update.constants";
import { checkoutTag, latestRelease } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:xenithium                  move the checkout to the newest release tag
//   bun run update:engine:xenithium -- --tag=v0.2.0  move to one specific tag
//
// Xenithium has no prebuilt binary: an image tag only changes when you rebuild the 4.13 GB Docker
// image, which upstream expects to be throttled (XEN_BUILD_JOBS) and which needs
// scripts/xenithium.build-jobs.patch applied to the checkout first. So this command moves the source
// and prints the build commands instead of running them; see content/setup.md section 8.

const host = sshHost();
const requestedTag = Bun.argv.find((argument) => argument.startsWith("--tag="))?.slice("--tag=".length);

const currentTag = async (): Promise<string> => requireSuccess(host, await runScript(host, `git -C ${XENITHIUM_DIR} describe --tags`)).trim().replace(/^v/, "");

const targetTag = async (): Promise<string> => {
  if (requestedTag) return requestedTag.replace(/^v/, "");
  const release = await latestRelease(REPO_OF_ENGINE.xenithium);
  return release.tag_name.replace(/^v/, "");
};

await cli(async () => {
  const target = await targetTag();
  const installed = await currentTag();
  if (installed === target) console.log(`Xenithium is already at v${target}; nothing to do.`);
  else {
    console.log(`Xenithium v${installed} -> v${target}`);
    await checkoutTag(host, XENITHIUM_DIR, `v${target}`);
  }
  console.log(
    [
      "",
      "Rebuild the engine image when you want to serve it (about nine minutes with the throttled jobs):",
      `  ssh <host> 'cd ${XENITHIUM_DIR} && git apply /tmp/xenithium.build-jobs.patch'`,
      `  ssh <host> 'cd ${XENITHIUM_DIR} && XEN_BUILD_JOBS=6 scripts/docker.sh build'`,
      `Then switch with: bun run switch:coding -- --service=xenithium. Upstream branch for comparison: origin/${XENITHIUM_BRANCH}.`,
    ].join("\n"),
  );
});