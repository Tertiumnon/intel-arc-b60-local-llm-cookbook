#!/usr/bin/env bun
import { BLINE_BUILD, BLINE_DIR, BLINE_ROLLBACK_DIR, REPO_OF_ENGINE } from "../engine--update/engine--update.constants";
import { checkoutTag, isBLineNewer, latestRelease, servingUnits } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:b-line                     move the checkout and rebuild the engine to the newest release
//   bun run update:engine:b-line -- --check          report installed vs newest and change nothing (read-only)
//   bun run update:engine:b-line -- --tag=v1.5.7     pin a release instead of taking the newest
//   bun run rollback:engine:b-line                   put back the build and checkout the last update replaced
//
// b-line is a Xenithium fork with no prebuilt binary: the runner execs build/xenithium-server in the checkout at
// /models/b-line/source, so an update moves the checkout to a release tag and rebuilds that one binary with
// scripts/build-host.sh. The serving services are stopped before the rebuild and started again afterwards
// whatever happens, so nothing starts the unit against a build directory that is mid-rewrite. The whole build
// directory plus the live commit is saved under /models/b-line/.cookbook-rollback/<stamp>/ before anything is
// fetched, which is what `bun run rollback:engine:b-line` restores without a rebuild.
//
// Model units are never rewritten here: this moves the engine, and switching models stays `bun run switch:*`.

const host = sshHost();
const rollsBack = Bun.argv.includes("--rollback");
const checkOnly = Bun.argv.includes("--check");
const flag = (name: string): string | undefined => Bun.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

const installedTag = async (): Promise<string> =>
  requireSuccess(host, await runScript(host, `git -C ${BLINE_DIR} describe --tags`)).trim();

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

const backupState = async (): Promise<string> => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const script = [
    "set -euo pipefail",
    `dir="${BLINE_ROLLBACK_DIR}/${stamp}"`,
    `mkdir -p "$dir"`,
    `git -C ${BLINE_DIR} rev-parse HEAD > "$dir/commit.txt"`,
    `git -C ${BLINE_DIR} describe --tags > "$dir/tag.txt"`,
    `cp -a ${BLINE_BUILD} "$dir/build"`,
    `echo "$dir"`,
  ].join("\n");
  const dir = requireSuccess(host, await runScript(host, script)).trim().split("\n").pop();
  if (!dir?.startsWith(BLINE_ROLLBACK_DIR)) throw new Error(`b-line did not report a rollback folder under ${BLINE_ROLLBACK_DIR}; stop and check the server before updating`);
  return dir;
};

const latestStateDir = async (): Promise<string> => {
  const listing = await runScript(host, `ls -1 ${BLINE_ROLLBACK_DIR} 2>/dev/null | sort | tail -1`);
  const dir = listing.code === 0 ? listing.output.trim() : "";
  if (!dir) throw new Error(`No rollback state under ${BLINE_ROLLBACK_DIR}; it appears only after "bun run update:engine:b-line" has run once`);
  return `${BLINE_ROLLBACK_DIR}/${dir}`;
};

/** Put the engine back without a rebuild: the saved build directory and the saved commit. */
const rollback = async (): Promise<void> => {
  const dir = await latestStateDir();
  const script = [
    "set -euo pipefail",
    `cd ${BLINE_DIR}`,
    `git checkout --detach "$(< "${dir}/commit.txt")"`,
    `rm -rf ${BLINE_BUILD}`,
    `cp -a "${dir}/build" ${BLINE_BUILD}`,
    `test -x ${BLINE_BUILD}/xenithium-server`,
    `git -C ${BLINE_DIR} describe --tags`,
  ].join("\n");
  const output = requireSuccess(host, await runScript(host, script)).trim();
  console.log(`Restored ${output} from ${dir}. Nothing was restarted: switch back with "bun run switch:*" when the server is idle.`);
};

await cli(async () => {
  if (rollsBack) {
    await rollback();
    return;
  }
  const installed = await installedTag();
  const target = flag("tag") ?? (await latestRelease(REPO_OF_ENGINE["b-line"])).tag_name;
  if (checkOnly) {
    console.log(`b-line      ${installed}; newest upstream ${target}`);
    console.log(isBLineNewer(target, installed) ? "UPDATE available." : "Already at the newest release.");
    return;
  }
  if (target === installed) {
    console.log(`b-line is already at ${target}; nothing to do.`);
    return;
  }
  if (!isBLineNewer(target, installed)) {
    throw new Error(`${target} is not newer than the installed ${installed}; go back to a saved state with "bun run rollback:engine:b-line"`);
  }
  // The state copy does not need the units down - copying a running build is safe - so it happens first and the
  // stop covers only the rebuild, which is the part that rewrites the binary the runner execs.
  console.log(`Rollback state saved in ${await backupState()}`);
  const stopped = await activeServingUnits();
  try {
    if (stopped.length > 0) {
      console.log(`Stopping the serving services for the update: ${stopped.join(", ")}`);
      await changeUnits("stop", stopped);
    }
    console.log(`b-line ${installed} -> ${target}`);
    await checkoutTag(host, BLINE_DIR, target);
    console.log(`Building xenithium-server from ${BLINE_DIR} (scripts/build-host.sh); this takes a few minutes.`);
    requireSuccess(host, await runScript(host, [`cd ${BLINE_DIR}`, "scripts/build-host.sh xenithium-server"].join("\n")));
    requireSuccess(host, await runScript(host, `test -x ${BLINE_BUILD}/xenithium-server && git -C ${BLINE_DIR} describe --tags`));
    console.log(`\nInstalled b-line ${target}.`);
    console.log("Verify with: bun run versions. Undo with: bun run rollback:engine:b-line.");
  } finally {
    if (stopped.length > 0) {
      console.log(`Starting the services that were running before the update: ${stopped.join(", ")}`);
      await changeUnits("start", stopped);
    }
  }
});