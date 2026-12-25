#!/usr/bin/env bun
import { INFERZERO_DIR, INFERZERO_ROLLBACK_DIR, REPO_OF_ENGINE } from "../engine--update/engine--update.constants";
import { isNewerVersion, latestRelease, parseInferzeroRelease, servingUnits } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:inferzero                     move the engine to the newest release tarball
//   bun run update:engine:inferzero -- --check          report installed vs newest and change nothing (read-only)
//   bun run update:engine:inferzero -- --tag=2026.12.25.01   pin a release instead of taking the newest
//   bun run rollback:engine:inferzero                   put back the release the last update replaced
//
// inferzero ships self-contained release tarballs, so an update is a download, an extract and a symlink swap - no
// build step. Every runner execs /models/inferzero/current/bin/serverz, so the `current` symlink is the whole
// engine and the swap is atomic (ln to a temp name, mv -T over the link). The 2026-12-21 xe-serve lesson applies
// the same way: the serving services are stopped before the swap and started again afterwards whatever happens, so
// nothing can start a unit against a `current` that points at a directory that does not exist yet.
//
// Rollback state is the symlink target that was live, saved under /models/inferzero/.cookbook-rollback/<stamp>/
// before anything is downloaded, which is what `bun run rollback:engine:inferzero` restores.
//
// Model units are never rewritten here: this moves the engine, and switching models stays `bun run switch:*`.

const host = sshHost();
const repo = REPO_OF_ENGINE["inferzero"];
const rollsBack = Bun.argv.includes("--rollback");
const checkOnly = Bun.argv.includes("--check");
const flag = (name: string): string | undefined => Bun.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

const installedRelease = async (): Promise<{ dir: string; tag: string; sha: string } | null> => {
  const result = await runScript(host, `readlink ${INFERZERO_DIR}/current 2>/dev/null || true`);
  const target = result.output.trim();
  if (target === "") return null;
  const name = target.split("/").pop() ?? "";
  const parsed = parseInferzeroRelease(name);
  if (!parsed) throw new Error(`${INFERZERO_DIR}/current points at "${target}", which is not an inferzero release dir; check the server before updating`);
  return { dir: name, ...parsed };
};

const tarballFor = async (tag: string): Promise<string> => {
  const response = await fetch(`https://api.github.com/repos/${repo}/releases/tags/${tag}`, { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for release ${tag} of ${repo}; check the tag by hand`);
  const release = (await response.json()) as { assets: Array<{ name: string; browser_download_url: string }> };
  const asset = release.assets.find((candidate) => candidate.name.startsWith(`inferzero-${tag}-`) && candidate.name.endsWith("-linux-x64.tar.gz"));
  if (!asset) throw new Error(`Release ${tag} of ${repo} carries no linux-x64 tarball; list them by hand at https://github.com/${repo}/releases/tag/${tag}`);
  return asset.browser_download_url;
};

const downloadAndExtract = async (url: string, dirName: string): Promise<void> => {
  const tarball = `${INFERZERO_DIR}/${dirName}.tar.gz`;
  const script = [
    "set -euo pipefail",
    `curl -fL --retry 3 -o "${tarball}" "${url}"`,
    `tar -xzf "${tarball}" -C ${INFERZERO_DIR}`,
    `rm "${tarball}"`,
    `test -x ${INFERZERO_DIR}/${dirName}/bin/serverz`,
  ].join("\n");
  requireSuccess(host, await runScript(host, script));
};

// The atomic part: build the new link under a temp name, then rename it over the old one in the same directory, so
// a reader either sees the old target or the new one, never a missing `current`.
const swapLink = async (dirName: string): Promise<void> => {
  const script = [
    "set -euo pipefail",
    `ln -s "${dirName}" ${INFERZERO_DIR}/current.swap.$$`,
    `mv -Tf ${INFERZERO_DIR}/current.swap.$$ ${INFERZERO_DIR}/current`,
    `readlink ${INFERZERO_DIR}/current`,
  ].join("\n");
  const after = requireSuccess(host, await runScript(host, script)).trim();
  if (after !== dirName) throw new Error(`${INFERZERO_DIR}/current points at "${after}" after the swap, expected "${dirName}"; undo with "bun run rollback:engine:inferzero"`);
};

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

const backupState = async (installed: { dir: string }): Promise<string> => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const script = [
    "set -euo pipefail",
    `dir="${INFERZERO_ROLLBACK_DIR}/${stamp}"`,
    `mkdir -p "$dir"`,
    `echo "${installed.dir}" > "$dir/target.txt"`,
    `echo "$dir"`,
  ].join("\n");
  const dir = requireSuccess(host, await runScript(host, script)).trim().split("\n").pop();
  if (!dir?.startsWith(INFERZERO_ROLLBACK_DIR)) throw new Error(`inferzero did not report a rollback folder under ${INFERZERO_ROLLBACK_DIR}; stop and check the server before updating`);
  return dir;
};

const latestStateDir = async (): Promise<string> => {
  const listing = await runScript(host, `ls -1 ${INFERZERO_ROLLBACK_DIR} 2>/dev/null | sort | tail -1`);
  const dir = listing.code === 0 ? listing.output.trim() : "";
  if (!dir) throw new Error(`No rollback state under ${INFERZERO_ROLLBACK_DIR}; it appears only after "bun run update:engine:inferzero" has run once`);
  return `${INFERZERO_ROLLBACK_DIR}/${dir}`;
};

const rollback = async (): Promise<void> => {
  const dir = await latestStateDir();
  const target = requireSuccess(host, await runScript(host, `cat "${dir}/target.txt"`)).trim();
  const parsed = parseInferzeroRelease(target);
  if (!parsed) throw new Error(`${dir}/target.txt holds "${target}", which is not an inferzero release dir; check the server before rolling back`);
  requireSuccess(host, await runScript(host, `test -x ${INFERZERO_DIR}/${target}/bin/serverz`));
  await swapLink(target);
  console.log(`\nRestored ${parsed.tag} (${target}) from ${dir}. Nothing was restarted: switch back with "bun run switch:*" when the server is idle.`);
};

await cli(async () => {
  if (rollsBack) {
    await rollback();
    return;
  }
  const installed = await installedRelease();
  const target = flag("tag") ?? (await latestRelease(repo)).tag_name;
  if (checkOnly) {
    console.log(`inferzero    ${installed ? `${installed.tag} (commit ${installed.sha})` : "not installed"}; newest upstream ${target}`);
    console.log(installed && isNewerVersion(target, installed.tag) ? "UPDATE available." : "Already at the newest release.");
    return;
  }
  if (installed?.tag === target) {
    console.log(`inferzero is already at ${target}; nothing to do.`);
    return;
  }
  if (installed && !isNewerVersion(target, installed.tag)) {
    throw new Error(`${target} is not newer than the installed ${installed.tag}; go back to a saved state with "bun run rollback:engine:inferzero"`);
  }
  const url = await tarballFor(target);
  const dirName = url.split("/").pop()?.replace(/\.tar\.gz$/, "");
  if (!dirName) throw new Error(`Could not read a release dir name from ${url}; check the asset by hand`);
  // The state copy does not need the unit down - it records a symlink target, not a running file - so it happens
  // first and the stop covers only the swap, which is the part that moves `current`.
  if (installed) console.log(`Rollback state saved in ${await backupState(installed)}`);
  const stopped = await activeServingUnits();
  try {
    if (stopped.length > 0) {
      console.log(`Stopping the serving services for the update: ${stopped.join(", ")}`);
      await changeUnits("stop", stopped);
    }
    console.log(`inferzero ${installed?.tag ?? "none"} -> ${target} (dir ${dirName})`);
    await downloadAndExtract(url, dirName);
    await swapLink(dirName);
    console.log(`\nInstalled inferzero ${target} (commit ${parseInferzeroRelease(dirName)?.sha ?? "?"}).`);
    console.log("Verify with: bun run versions. Undo with: bun run rollback:engine:inferzero.");
  } finally {
    if (stopped.length > 0) {
      console.log(`Starting the services that were running before the update: ${stopped.join(", ")}`);
      await changeUnits("start", stopped);
    }
  }
});