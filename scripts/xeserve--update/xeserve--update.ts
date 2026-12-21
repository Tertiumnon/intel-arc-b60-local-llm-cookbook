#!/usr/bin/env bun
import { REPO_OF_ENGINE, XESERVE_BIN, XESERVE_BUILD, XESERVE_DIR, XESERVE_KERNELS, XESERVE_ROLLBACK_DIR } from "../engine--update/engine--update.constants";
import { checkoutTag, isXeServeNewer, latestRelease, parseXeserveVersion, servingUnits } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import type { XeserveVersion } from "../engine--update/engine--update.types";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:xe-serve                     move the checkout and the installed engine to the newest release
//   bun run update:engine:xe-serve -- --check          report installed vs newest and change nothing (read-only)
//   bun run update:engine:xe-serve -- --tag=v0.17.1    pin a release instead of taking the newest
//   bun run rollback:engine:xe-serve                   put back the binary, kernels and checkout the last update replaced
//
// 2026-12-21: this update was done by hand in one script and cost the box six minutes of downtime, because a source
// build writes over build/xe-serve while the symlink still points at it - anything that started the unit inside that
// window got "xe-serve: No such file or directory" (exit 127). So the service is stopped before the build and started
// again afterwards whatever the outcome, exactly as update:engine:strata does, and the rollback state is copied
// before the stop so the window is only as long as the build itself.
//
// The engine is a Git checkout at /models/xe-serve/source plus the binary every runner execs through
// $HOME/.local/bin/xe-serve. ./install.sh rebuilds in place and re-points that symlink, and it hardcodes its own
// release version, so the checkout has to move to the tag first. Rollback state - the commit, the version string,
// the binary and the kernel pack that were live - is copied into
// /models/xe-serve/.cookbook-rollback/<stamp>/ before anything is fetched, which is what
// `bun run rollback:engine:xe-serve` restores without a rebuild or a download.
//
// Model units are never rewritten here: this moves the engine, and switching models stays `bun run switch:*`.

const host = sshHost();
const rollsBack = Bun.argv.includes("--rollback");
const checkOnly = Bun.argv.includes("--check");
const flag = (name: string): string | undefined => Bun.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

const installedVersion = async (): Promise<XeserveVersion> =>
  parseXeserveVersion(requireSuccess(host, await runScript(host, `${XESERVE_BIN} --version`)));

const newestTag = async (): Promise<string> => (await latestRelease(REPO_OF_ENGINE["xe-serve"])).tag_name;

// The services that own port 8080 one at a time, from the root helper's SERVICES map, narrowed to the ones running.
const activeServingUnits = async (): Promise<readonly string[]> => {
  const units = await servingUnits();
  const script = ["for unit in " + units.join(" ") + "; do", '  if systemctl is-active --quiet "$unit"; then echo "$unit"; fi', "done"].join("\n");
  return requireSuccess(host, await runScript(host, script))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
};

const changeUnits = async (action: "stop" | "start", units: readonly string[]): Promise<void> => {
  if (units.length === 0) return;
  requireSuccess(host, await runScript(host, ["set -euo pipefail", ...units.map((unit) => `sudo -n systemctl ${action} "${unit}"`)].join("\n")));
};

/**
 * Copy the engine that is live right now somewhere it survives the update, before anything is fetched. The binary and
 * the kernel pack go together: a release running kernels built for another release fails at load time, not at install
 * time, and v0.17.0 shipped the Muse engine and a mandatory 0-spill pack as one change.
 */
const backupState = async (installed: XeserveVersion): Promise<string> => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const script = [
    "set -euo pipefail",
    `dir="${XESERVE_ROLLBACK_DIR}/${stamp}"`,
    `mkdir -p "$dir"`,
    `echo "${installed.version}" > "$dir/version.txt"`,
    `git -C ${XESERVE_DIR} rev-parse HEAD > "$dir/commit.txt"`,
    `${XESERVE_BIN} --version > "$dir/banner.txt"`,
    `cp -a ${XESERVE_BUILD}/xe-serve "$dir/xe-serve"`,
    `cp -a ${XESERVE_KERNELS} "$dir/kernels"`,
    `echo "$dir"`,
  ].join("\n");
  const dir = requireSuccess(host, await runScript(host, script)).trim().split("\n").pop();
  if (!dir?.startsWith(XESERVE_ROLLBACK_DIR)) throw new Error(`xe-serve did not report a rollback folder under ${XESERVE_ROLLBACK_DIR}; stop and check the server before updating`);
  return dir;
};

const install = async (): Promise<void> => {
  console.log(`Building and installing from ${XESERVE_DIR}; this replaces ${XESERVE_BUILD}/xe-serve in place.`);
  const output = requireSuccess(host, await runScript(host, [`cd ${XESERVE_DIR}`, "./install.sh --install-bin < /dev/null"].join("\n")));
  console.log(output.split("\n").filter((line) => line.trim().length > 0).slice(-3).join("\n"));
};

const latestStateDir = async (): Promise<string> => {
  const listing = await runScript(host, `ls -1 ${XESERVE_ROLLBACK_DIR} 2>/dev/null | sort | tail -1`);
  const dir = listing.code === 0 ? listing.output.trim() : "";
  if (!dir) throw new Error(`No rollback state under ${XESERVE_ROLLBACK_DIR}; it appears only after "bun run update:engine:xe-serve" has run once`);
  return `${XESERVE_ROLLBACK_DIR}/${dir}`;
};

/** Put the engine back without a rebuild or a download: the saved binary, the saved pack, the saved commit. */
const rollback = async (): Promise<void> => {
  const dir = await latestStateDir();
  const script = [
    "set -euo pipefail",
    `cd ${XESERVE_DIR}`,
    `git checkout --detach "$(< "${dir}/commit.txt")"`,
    `mkdir -p ${XESERVE_BUILD}`,
    `cp -a "${dir}/xe-serve" ${XESERVE_BUILD}/xe-serve`,
    `chmod 0755 ${XESERVE_BUILD}/xe-serve`,
    `rm -rf ${XESERVE_KERNELS}`,
    `cp -a "${dir}/kernels" ${XESERVE_KERNELS}`,
    `${XESERVE_BIN} --version`,
  ].join("\n");
  const output = requireSuccess(host, await runScript(host, script)).trim();
  console.log(output);
  console.log(`\nRestored from ${dir}. Nothing was restarted: switch back with "bun run switch:*" when the server is idle.`);
};

await cli(async () => {
  if (rollsBack) {
    await rollback();
    return;
  }
  const installed = await installedVersion();
  const target = flag("tag") ?? (await newestTag());
  if (checkOnly) {
    console.log(`xe-serve    ${installed.version} (commit ${installed.commit}, kernel pack ${installed.kernelPack}); newest upstream ${target}`);
    console.log(isXeServeNewer(target, installed.version) ? "UPDATE available." : "Already at the newest release.");
    return;
  }
  if (target.replace(/^v/, "") === installed.version) {
    console.log(`xe-serve is already at ${target}; nothing to do.`);
    return;
  }
  if (!isXeServeNewer(target, installed.version)) {
    throw new Error(`${target} is not newer than the installed ${installed.version}; go back to a saved state with "bun run rollback:engine:xe-serve"`);
  }
  // The state copy does not need the unit down - copying a running binary is safe - so it happens first and the stop
  // covers only the build, which is the part that writes over the file the symlink points at.
  console.log(`Rollback state saved in ${await backupState(installed)}`);
  const stopped = await activeServingUnits();
  try {
    if (stopped.length > 0) {
      console.log(`Stopping the serving services for the update: ${stopped.join(", ")}`);
      await changeUnits("stop", stopped);
    }
    console.log(`xe-serve ${installed.version} -> ${target} (kernel pack ${installed.kernelPack} -> the pack this release ships)`);
    await checkoutTag(host, XESERVE_DIR, target);
    await install();
    const after = await installedVersion();
    if (after.version !== target.replace(/^v/, "")) {
      throw new Error(`xe-serve reports ${after.version} after installing ${target}; undo with "bun run rollback:engine:xe-serve" and check ${XESERVE_DIR}`);
    }
    console.log(`\nInstalled ${after.version} (commit ${after.commit}, kernel pack ${after.kernelPack}/sha256 ${after.kernelSha}).`);
    console.log("Verify with: bun run versions. Undo with: bun run rollback:engine:xe-serve.");
  } finally {
    if (stopped.length > 0) {
      console.log(`Starting the services that were running before the update: ${stopped.join(", ")}`);
      await changeUnits("start", stopped);
    }
  }
});
