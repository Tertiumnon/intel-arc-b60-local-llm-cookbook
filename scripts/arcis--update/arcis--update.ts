#!/usr/bin/env bun
import { ARCIS_DIR, ARCIS_IMAGE, ARCIS_IMAGE_SUFFIX, ARCIS_ROLLBACK_DIR, REPO_OF_ENGINE } from "../engine--update/engine--update.constants";
import { arcisBareVersion, arcisImageTagFor, arcisRunnerTags, isNewerVersion, latestRelease } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:arcis                     move the engine to the newest release image
//   bun run update:engine:arcis -- --check          report installed vs newest and change nothing (read-only)
//   bun run update:engine:arcis -- --tag=1.14.0     pin a release; a bare version takes the -bmg-g21 suffix
//   bun run rollback:engine:arcis                   put back the image tag the last update replaced
//
// arcis ships as a Docker image and the runners under /models/arcis name its tag, so an update is a pull plus a
// rewrite of the image references in those runners. No serving unit is stopped, and this is the one engine update
// that does not follow the 2026-12-21 xe-serve lesson: the lesson was about a window where a live path names a
// component that does not exist yet, and here both images exist on the server for the whole window - the old one is
// never removed, a pull does not touch a running container, and the runner text is read only at the next start. A
// running arcis keeps its old image until its next start, which is the switch's decision, not this command's.
//
// Rollback state is the image tag the runners name, saved under /models/arcis/.cookbook-rollback/<stamp>/ before
// the runners are rewritten - the pull changes nothing live, and the old image stays pulled, so the rollback needs
// no network.
//
// Model units are never rewritten here: this moves the engine, and switching models stays `bun run switch:*`.

const host = sshHost();
const repo = REPO_OF_ENGINE.arcis;
const rollsBack = Bun.argv.includes("--rollback");
const checkOnly = Bun.argv.includes("--check");
const tagFlag = Bun.argv.find((arg) => arg.startsWith("--tag="))?.slice("--tag=".length);

const imageOf = (tag: string): string => `${ARCIS_IMAGE}:${tag}`;

// The image's own version label, as the release build stamps it (Dockerfile: --build-arg VERSION). An image whose
// label disagrees with its tag is a wrong image, and refusing it is the point of reading the label; a build that
// stamped no version leaves the label "unknown" and is a warning, not a failure.
const imageVersionLabel = async (image: string): Promise<string> =>
  requireSuccess(host, await runScript(host, `docker image inspect --format '{{ index .Config.Labels "org.opencontainers.image.version" }}' "${image}"`)).trim();

const installedTag = async (): Promise<string> => {
  const tags = await arcisRunnerTags(host);
  if (tags.length === 0) throw new Error(`No runner in ${ARCIS_DIR} names an arcis image; install one as described in content/code_generation/INSTALL.md before updating`);
  if (new Set(tags).size > 1) throw new Error(`The runners in ${ARCIS_DIR} name different images (${tags.join(", ")}); bring them to one tag by hand before updating`);
  return tags[0] as string;
};

const rewriteRunners = async (from: string, to: string): Promise<void> => {
  const script = [
    "set -euo pipefail",
    "shopt -s nullglob",
    "runners=(/models/arcis/run-*.sh)",
    'if [ "${#runners[@]}" -eq 0 ]; then echo "No runner in /models/arcis to rewrite" >&2; exit 3; fi',
    `sed -i "s|${ARCIS_IMAGE}:${from}|${ARCIS_IMAGE}:${to}|g" "\${runners[@]}"`,
  ].join("\n");
  requireSuccess(host, await runScript(host, script));
  const tags = await arcisRunnerTags(host);
  if (tags.length !== 1 || tags[0] !== to) throw new Error(`The runners in ${ARCIS_DIR} name ${tags.join(", ") || "nothing"} after the rewrite, expected ${to}; undo with "bun run rollback:engine:arcis"`);
};

const backupState = async (installed: string): Promise<string> => {
  const stamp = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15);
  const script = [
    "set -euo pipefail",
    `dir="${ARCIS_ROLLBACK_DIR}/${stamp}"`,
    `mkdir -p "$dir"`,
    `echo "${installed}" > "$dir/image.txt"`,
    `echo "$dir"`,
  ].join("\n");
  const dir = requireSuccess(host, await runScript(host, script)).trim().split("\n").pop();
  if (!dir?.startsWith(ARCIS_ROLLBACK_DIR)) throw new Error(`arcis did not report a rollback folder under ${ARCIS_ROLLBACK_DIR}; stop and check the server before updating`);
  return dir;
};

const latestStateDir = async (): Promise<string> => {
  const listing = await runScript(host, `ls -1 ${ARCIS_ROLLBACK_DIR} 2>/dev/null | sort | tail -1`);
  const dir = listing.code === 0 ? listing.output.trim() : "";
  if (!dir) throw new Error(`No rollback state under ${ARCIS_ROLLBACK_DIR}; it appears only after "bun run update:engine:arcis" has run once`);
  return `${ARCIS_ROLLBACK_DIR}/${dir}`;
};

const rollback = async (): Promise<void> => {
  const dir = await latestStateDir();
  const saved = requireSuccess(host, await runScript(host, `cat "${dir}/image.txt"`)).trim();
  if (!saved) throw new Error(`${dir}/image.txt is empty; check the server before rolling back`);
  requireSuccess(host, await runScript(host, `docker image inspect --format '{{.Id}}' "${imageOf(saved)}"`));
  const current = await installedTag();
  if (current === saved) {
    console.log(`arcis already runs the saved image ${saved}; nothing to roll back.`);
    return;
  }
  await rewriteRunners(current, saved);
  console.log(`\nRestored the image tag ${saved} from ${dir}. Nothing was restarted: the next arcis start uses it. Undo by hand if needed.`);
};

await cli(async () => {
  if (rollsBack) {
    await rollback();
    return;
  }
  const tags = await arcisRunnerTags(host);
  if (tags.length > 1) throw new Error(`The runners in ${ARCIS_DIR} name different images (${tags.join(", ")}); bring them to one tag by hand before updating`);
  const installed = tags[0] ?? null;
  const release = await latestRelease(repo);
  const target = tagFlag ? arcisImageTagFor(tagFlag) : arcisImageTagFor(release.tag_name);
  if (checkOnly) {
    const newest = arcisImageTagFor(release.tag_name);
    console.log(
      `arcis       image       ${installed ?? "not installed"}; newest upstream ${newest} (${release.published_at.slice(0, 10)})${tagFlag ? `; pinned target ${target}` : ""}`,
    );
    if (installed && isNewerVersion(arcisBareVersion(newest), arcisBareVersion(installed))) console.log("UPDATE available.");
    else if (installed) console.log("Already at the newest release.");
    return;
  }
  if (installed === target) {
    console.log(`arcis is already at ${target}; nothing to do.`);
    return;
  }
  if (installed && !isNewerVersion(arcisBareVersion(target), arcisBareVersion(installed)) && arcisBareVersion(target) !== arcisBareVersion(installed)) {
    throw new Error(`${target} is not newer than the installed ${installed}; go back to a saved state with "bun run rollback:engine:arcis"`);
  }
  // An installed tag and the target can share the version core and differ only in the build suffix (a hand-written
  // runner naming a bare tag); that rewrite is the fix, not a downgrade, so it passes the guard above.
  console.log(`Pulling ${imageOf(target)}${tagFlag ? " (pinned by --tag)" : ` (newest upstream, ${release.published_at.slice(0, 10)})`}...`);
  requireSuccess(host, await runScript(host, `docker pull --quiet "${imageOf(target)}"`));
  const label = await imageVersionLabel(imageOf(target));
  if (label !== "" && label !== "unknown" && label !== arcisBareVersion(target)) {
    throw new Error(`The image ${imageOf(target)} carries version label "${label}", not "${arcisBareVersion(target)}"; it is not the release's image. Remove it and retry: docker rmi "${imageOf(target)}"`);
  }
  if (label === "" || label === "unknown") console.log(`Warning: the image carries no version label ("${label || "absent"}"), so its version cannot be verified against the release.`);
  if (installed) {
    const dir = await backupState(installed);
    console.log(`Rollback state saved in ${dir}`);
  }
  if (installed) await rewriteRunners(installed, target);
  else console.log(`No runner named an image, so there is nothing to rewrite; install one as described in content/code_generation/INSTALL.md with ${imageOf(target)}.`);
  const active = await runScript(host, "systemctl is-active --quiet arcis.service && echo active || echo inactive");
  if (active.output.trim() === "active") console.log("Note: arcis.service is running; it keeps the previous image until its next start.");
  console.log(`\nInstalled arcis ${target}. Verify with: bun run versions. Undo with: bun run rollback:engine:arcis.`);
  console.log("Nothing was stopped or restarted: a pull never touches a running container, and the runners are read at the next start.");
});