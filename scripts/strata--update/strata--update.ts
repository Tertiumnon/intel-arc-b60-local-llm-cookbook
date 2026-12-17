#!/usr/bin/env bun
import { ROLLBACK_DIR, STRATA_CLI, STRATA_DIR, STRATA_MODEL_RUNNING_EXIT } from "../engine--update/engine--update.constants";
import { checkoutBranch, isNewerVersion, servingUnits, staleStrataEngines } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import type { StrataUpdateCheck } from "../engine--update/engine--update.types";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:strata                  move to the newest Strata and swap stale engine components
//   bun run rollback:engine:strata                put back the version and configs the last update replaced
//
// Two things update on their own schedules and both count as work here: the checkout/app, and the installed engine
// components - the feed can offer a newer engine for an installed shape while the checkout already sits at the
// newest tag (2026-12-17: q4_lite was 0.1.74 at checkout 0.2.33, and the GSQ-RCO pack needs 0.1.83).
//
// The engine swap test-starts the new engine on port 8080, so the command stops every service the root helper
// manages first and starts the ones that were running again afterwards, whatever the outcome (it therefore needs
// the server's passwordless sudo). A stray process outside those units still has to be found by hand.
//
// The checkout at /models/Strata is a Git clone, so "updating" means fast-forwarding its `main`
// branch to origin and letting ./setup.sh --update refresh the venv and installed configs. Upstream's
// updater refuses a detached HEAD ("This folder is on a fixed release, not a branch"), which is why
// this follows the branch instead of pinning a tag; `git describe --tags` reports where it landed. Everything that could be disturbed is copied into
// /models/Strata/.cookbook-rollback/<timestamp>/ first, which is what `bun run rollback:engine:strata`
// restores. The service unit and the llama.cpp helper are never touched here.

const host = sshHost();

const installedTag = async (): Promise<string> => requireSuccess(host, await runScript(host, `git -C ${STRATA_DIR} describe --tags`)).trim();

const assertCleanCheckout = async (): Promise<void> => {
  const dirty = requireSuccess(host, await runScript(host, `git -C ${STRATA_DIR} status --porcelain --untracked-files=no | head -5`)).trim();
  if (dirty) throw new Error(`The Strata checkout has local changes to tracked files; commit or discard them on the server first:\n${dirty}`);
};

const newestVersion = async (): Promise<{ version: string; check: StrataUpdateCheck }> => {
  const result = await runScript(host, `${STRATA_CLI} update --check --output json`);
  const check = JSON.parse(requireSuccess(host, result)) as StrataUpdateCheck;
  const version = check.app.offered;
  if (!version) throw new Error("The Strata update feed offered no app version; run `strata update --check` by hand on the server");
  return { version, check };
};

const backupState = async (tag: string): Promise<string> => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const script = [
    "set -euo pipefail",
    `dir="${ROLLBACK_DIR}/${stamp}"`,
    `mkdir -p "$dir/configs"`,
    `echo "${tag}" > "$dir/tag.txt"`,
    `${STRATA_CLI} components engines --output json > "$dir/components.json"`,
    `cd ${STRATA_DIR}`,
    `for file in *.json run-*.sh; do [ -e "$file" ] && cp -a "$file" "$dir/configs/"; done`,
    `echo "$dir"`,
  ].join("\n");
  const dir = requireSuccess(host, await runScript(host, script)).trim();
  if (!dir.startsWith(ROLLBACK_DIR)) throw new Error(`Strata did not report a rollback folder under ${ROLLBACK_DIR}; stop and check the server before updating`);
  return dir;
};

const refreshInstall = async (): Promise<void> => {
  const script = [`cd ${STRATA_DIR}`, `./setup.sh --update < /dev/null`].join("\n");
  console.log(requireSuccess(host, await runScript(host, script)));
};

const swapEngine = async (): Promise<void> => {
  const result = await runScript(host, `${STRATA_CLI} update --yes`);
  if (result.code === STRATA_MODEL_RUNNING_EXIT) {
    throw new Error(
      "Strata still reports a serving model although every managed service is stopped; a stray process may hold port 8080 (check with: ssh <host> 'ss -ltnp | grep 8080')",
    );
  }
  console.log(requireSuccess(host, result));
};

const summaryOf = (check: StrataUpdateCheck): string =>
  check.shape_engines.map((engine) => `${engine.shape} ${engine.installed ?? "-"} -> ${engine.offered ?? "-"}`).join(", ");

// The services that own port 8080 one at a time, from the root helper's SERVICES map (servingUnits), narrowed to
// the ones actually running on the server.
const activeServingUnits = async (): Promise<readonly string[]> => {
  const units = await servingUnits();
  const script = [`for unit in ${units.join(" ")}; do`, '  if systemctl is-active --quiet "$unit"; then echo "$unit"; fi', "done"].join("\n");
  return requireSuccess(host, await runScript(host, script))
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
};

const changeUnits = async (action: "stop" | "start", units: readonly string[]): Promise<void> => {
  if (units.length === 0) return;
  const script = ["set -euo pipefail", ...units.map((unit) => `sudo -n systemctl ${action} "${unit}"`)].join("\n");
  requireSuccess(host, await runScript(host, script));
};

const portHeld = async (): Promise<boolean> => (await runScript(host, "ss -ltn | grep -q ':8080 '")).code === 0;

await cli(async () => {
  const currentTag = await installedTag();
  const current = currentTag.slice(1);
  const { version, check } = await newestVersion();
  const staleEngines = staleStrataEngines(check);
  const checkoutOutdated = isNewerVersion(version, current);
  if (!checkoutOutdated && staleEngines.length === 0) {
    console.log(`Strata is already at ${version}; nothing to do.`);
    return;
  }
  // The swap test-starts the new engine on port 8080, and Strata's own serving check cannot see a non-Strata
  // service there, so stop every managed service first and start the ones that were running again afterwards,
  // whatever the outcome below turns out to be.
  const stopped = await activeServingUnits();
  try {
    if (stopped.length > 0) {
      console.log(`Stopping the serving services for the update: ${stopped.join(", ")}`);
      await changeUnits("stop", stopped);
    }
    if (await portHeld()) {
      throw new Error(
        "Port 8080 is still held after stopping every service the root helper manages, so a process outside those units is serving. " +
          "Find it on the server (ssh <host> 'ss -ltnp | grep 8080'), stop it, then rerun bun run update:engine:strata.",
      );
    }
    console.log(`Strata ${current} -> ${version} (${summaryOf(check)})`);
    if (checkoutOutdated) {
      await assertCleanCheckout();
      console.log(`Rollback state saved in ${await backupState(currentTag)}`);
      const landed = await checkoutBranch(host, STRATA_DIR, "main");
      console.log(`Checkout is now on main at ${landed}`);
      if (!isNewerVersion(version, landed.replace(/^v/, "")) && landed !== `v${version}`) {
        console.log(`Note: main sits at ${landed} while the feed offered ${version}; setup.sh below decides what actually gets installed.`);
      }
      await refreshInstall();
    } else {
      console.log(
        `The checkout is already at ${version}; the stale engine components (${staleEngines
          .map((engine) => `${engine.shape} ${engine.installed} -> ${engine.offered}`)
          .join(", ")}) swap without touching it.`,
      );
      console.log(`Rollback state saved in ${await backupState(currentTag)}`);
    }
    await swapEngine();
    console.log(`\nVerify with: bun run versions. Undo with: bun run rollback:engine:strata.`);
  } finally {
    if (stopped.length > 0) {
      console.log(`Starting the services that were running before the update: ${stopped.join(", ")}`);
      await changeUnits("start", stopped);
    }
  }
});