#!/usr/bin/env bun
import { ROLLBACK_DIR, STRATA_CLI, STRATA_DIR, STRATA_MODEL_RUNNING_EXIT } from "../engine--update/engine--update.constants";
import { checkoutBranch, cli, isNewerVersion, requireSuccess, runOnServer, sshHostOrThrow } from "../engine--update/engine--update.utils";
import type { StrataUpdateCheck } from "../engine--update/engine--update.types";

// Usage:
//   bun run update:engine:strata                  move to the newest Strata; keeps a running service alone
//   bun run update:engine:strata -- --stop-model  also stop the model, swap the engine, start it again
//
// The checkout at /models/Strata is a Git clone, so "updating" means fast-forwarding its `main`
// branch to origin and letting ./setup.sh --update refresh the venv and installed configs. Upstream's
// updater refuses a detached HEAD ("This folder is on a fixed release, not a branch"), which is why
// this follows the branch instead of pinning a tag; `git describe --tags` reports where it landed. Everything that could be disturbed is copied into
// /models/Strata/.cookbook-rollback/<timestamp>/ first, which is what `bun run rollback:engine:strata`
// restores. The service unit and the llama.cpp helper are never touched here.

const host = sshHostOrThrow();
const stopsModel = Bun.argv.includes("--stop-model");

const installedTag = async (): Promise<string> => requireSuccess(host, await runOnServer(host, `git -C ${STRATA_DIR} describe --tags`)).trim();

const assertCleanCheckout = async (): Promise<void> => {
  const dirty = requireSuccess(host, await runOnServer(host, `git -C ${STRATA_DIR} status --porcelain --untracked-files=no | head -5`)).trim();
  if (dirty) throw new Error(`The Strata checkout has local changes to tracked files; commit or discard them on the server first:\n${dirty}`);
};

const newestVersion = async (): Promise<{ version: string; check: StrataUpdateCheck }> => {
  const result = await runOnServer(host, `${STRATA_CLI} update --check --output json`);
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
  const dir = requireSuccess(host, await runOnServer(host, script)).trim();
  if (!dir.startsWith(ROLLBACK_DIR)) throw new Error(`Strata did not report a rollback folder under ${ROLLBACK_DIR}; stop and check the server before updating`);
  return dir;
};

const refreshInstall = async (): Promise<void> => {
  const script = [`cd ${STRATA_DIR}`, `./setup.sh --update < /dev/null`].join("\n");
  console.log(requireSuccess(host, await runOnServer(host, script)));
};

const swapEngine = async (): Promise<void> => {
  const flags = stopsModel ? "--yes --stop-model --start-again" : "--yes";
  const result = await runOnServer(host, `${STRATA_CLI} update ${flags}`);
  if (result.code === STRATA_MODEL_RUNNING_EXIT) {
    console.log("A model is still serving port 8080, so Strata left the engine alone. Rerun with -- --stop-model when you can spare it.");
    return;
  }
  console.log(requireSuccess(host, result));
};

const summaryOf = (check: StrataUpdateCheck): string =>
  check.shape_engines.map((engine) => `${engine.shape} ${engine.installed ?? "-"} -> ${engine.offered ?? "-"}`).join(", ");

await cli(async () => {
  const currentTag = await installedTag();
  const current = currentTag.slice(1);
  const { version, check } = await newestVersion();
  if (!isNewerVersion(version, current)) {
    console.log(`Strata is already at ${version}; nothing to do.`);
    return;
  }
  console.log(`Strata ${current} -> ${version} (${summaryOf(check)})`);
  await assertCleanCheckout();
  console.log(`Rollback state saved in ${await backupState(currentTag)}`);
  const landed = await checkoutBranch(host, STRATA_DIR, "main");
  console.log(`Checkout is now on main at ${landed}`);
  if (!isNewerVersion(version, landed.replace(/^v/, "")) && landed !== `v${version}`) {
    console.log(`Note: main sits at ${landed} while the feed offered ${version}; setup.sh below decides what actually gets installed.`);
  }
  await refreshInstall();
  await swapEngine();
  console.log(`\nVerify with: bun run versions. Undo with: bun run rollback:engine:strata.`);
});