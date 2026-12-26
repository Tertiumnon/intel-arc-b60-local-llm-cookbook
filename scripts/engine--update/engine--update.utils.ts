import path from "node:path";
import { ARCIS_DIR, ARCIS_IMAGE_SUFFIX, RELEASE_API } from "./engine--update.constants";
import type { GitHubRelease, StrataUpdateCheck, VersionRow, XeserveVersion } from "./engine--update.types";
import { requireSuccess, runScript } from "../ssh--run/ssh--run";

export const latestRelease = async (repo: string): Promise<GitHubRelease> => {
  const response = await fetch(RELEASE_API(repo), { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for the latest release of ${repo}; check the tag by hand`);
  const release = (await response.json()) as Partial<GitHubRelease>;
  if (!release.tag_name || !release.published_at) throw new Error(`GitHub sent no tag for ${repo}; the release lookup is broken`);
  return release as GitHubRelease;
};

// inferzero release dirs and tarballs are named inferzero-<tag>-<sha>-linux-x64, and serverz has no --version
// flag, so the dir name behind the `current` symlink is the only version source an update can read.
const INFERZERO_RELEASE = /^inferzero-(\d{4}\.\d{2}\.\d{2}\.\d{2})-([0-9a-f]{7,40})-linux-x64$/;

export const parseInferzeroRelease = (dirname: string): { tag: string; sha: string } | null => {
  const match = INFERZERO_RELEASE.exec(dirname);
  return match ? { tag: match[1], sha: match[2] } : null;
};

// The arcis image tag a release becomes on this card: a bare version takes the B60 build's -bmg-g21 suffix, and a
// tag that already carries one (or any other shape) is used as given, so `--tag=1.14.0-bmg-g21` stays possible.
export const arcisImageTagFor = (version: string): string => {
  const bare = version.replace(/^v/, "");
  return /^\d+(?:\.\d+)+$/.test(bare) ? `${bare}${ARCIS_IMAGE_SUFFIX}` : bare;
};

// The version core of an image tag, for comparing two installed/ offered tags with or without the build suffix.
export const arcisBareVersion = (tag: string): string => tag.replace(new RegExp(`${ARCIS_IMAGE_SUFFIX}$`), "");

// The installed arcis version is recorded only in the runners' image references, so that is what an update reads.
// Every runner must name the same tag - the update script refuses to rewrite a mixed set - so more than one tag
// back is drift and is reported as such rather than picked from.
export const arcisRunnerTags = async (host: string): Promise<string[]> => {
  const script = [
    "set -euo pipefail",
    "shopt -s nullglob",
    "runners=(/models/arcis/run-*.sh)",
    'if [ "${#runners[@]}" -eq 0 ]; then exit 0; fi',
    'grep -hoE "urakozz/intel-arc-inference-server:[A-Za-z0-9._-]+" "${runners[@]}" | sed "s|urakozz/intel-arc-inference-server:||" | sort -u',
  ].join("\n");
  const result = await runScript(host, script);
  if (result.code !== 0) throw new Error(`Could not read the arcis image tags from the runners in ${ARCIS_DIR} (exit ${result.code}):\n${result.output}`);
  return result.output.split("\n").map((line) => line.trim()).filter((line) => line.length > 0);
};

const DOTTED_VERSION = /^\d+(?:\.\d+)+$/;

export const isNewerVersion = (candidate: string, installed: string): boolean => {
  const next = candidate.split(".").map(Number);
  const current = installed.split(".").map(Number);
  if ([...next, ...current].some((part) => !Number.isInteger(part))) {
    throw new Error(`Cannot compare versions "${candidate}" and "${installed}"; expected dot-separated numbers`);
  }
  for (let index = 0; index < Math.max(next.length, current.length); index += 1) {
    const left = next[index] ?? 0;
    const right = current[index] ?? 0;
    if (left !== right) return left > right;
  }
  return false;
};

// Moves a source checkout to a release tag. Fetching first means the tag does not have to exist
// locally, and the verify step turns a typo into a readable error instead of a Git stack.
export const checkoutTag = async (host: string, dir: string, tag: string): Promise<void> => {
  const script = [
    "set -euo pipefail",
    `cd ${dir}`,
    "git fetch --tags origin",
    `git rev-parse -q --verify "${tag}^{commit}" > /dev/null || { echo "No Git tag ${tag} in ${dir}; list them with: git -C ${dir} tag --list" >&2; exit 3; }`,
    `git checkout --detach "${tag}"`,
  ].join("\n");
  requireSuccess(host, await runScript(host, script));
};

/**
 * Move a clone onto a branch without detaching HEAD. Strata's own `setup.sh --update` refuses a detached HEAD and tells
 * the user to `git checkout main`, so updating by tag leaves the checkout half-refreshed - which is what happened on
 * 2026-12-14: the source moved to v0.2.31 while the venv and installed configs stayed on 0.2.28.
 */
export const checkoutBranch = async (host: string, dir: string, branch: string): Promise<string> => {
  const script = [
    "set -euo pipefail",
    `cd ${dir}`,
    "git fetch origin",
    `git rev-parse -q --verify "refs/heads/${branch}" > /dev/null || { echo "No local branch ${branch} in ${dir}; list them with: git -C ${dir} branch -a" >&2; exit 3; }`,
    `git checkout "${branch}"`,
    `git merge --ff-only "origin/${branch}"`,
  ].join("\n");
  requireSuccess(host, await runScript(host, script));
  // The tag gets its own call: runScript appends stderr after stdout, and git writes its
  // fetch/checkout messages to stderr, so the last line of a combined script would be one of those.
  const tag = requireSuccess(host, await runScript(host, `git -C ${dir} describe --tags`)).trim();
  if (!/^v?\d/.test(tag)) throw new Error(`Could not read a tag for ${dir} after moving to ${branch}; check it by hand: ssh <host> git -C ${dir} describe --tags`);
  return tag;
};

// A component whose installed version the feed cannot tell us about is left alone: printing
// "UPDATE" for it would be a guess.
export const isStale = (installed: string, newest: string): boolean =>
  DOTTED_VERSION.test(installed) && DOTTED_VERSION.test(newest) && isNewerVersion(newest, installed);

// "xe-serve 0.15.0-rc.4 (commit 388dcea096e7, kernel-pack v0.15.0-rc.4/sha256 6feb15bf, pack-schema 1, api v1, ...)"
export const XESERVE_VERSION_PATTERN = /^xe-serve (\S+) \(commit ([0-9a-f]{7,40}), kernel-pack (\S+)\/sha256 ([0-9a-f]{7,64})/m;

export const parseXeserveVersion = (output: string): XeserveVersion => {
  const match = XESERVE_VERSION_PATTERN.exec(output);
  if (!match) throw new Error(`Could not read an xe-serve version from "${output.trim()}"; check it by hand with: ssh <host> '$HOME/.local/bin/xe-serve --version'`);
  return { version: match[1] as string, commit: match[2] as string, kernelPack: match[3] as string, kernelSha: match[4] as string };
};

/**
 * Whether a candidate xe-serve release is newer than the installed one. isNewerVersion refuses the pre-release
 * suffixes xe-serve ships ("0.15.0-rc.4"), and the suffix is exactly what separates the installed build from the
 * release that added the Muse engine, so the numeric core decides first and a suffix only breaks a tie.
 */
export const isXeServeNewer = (candidate: string, installed: string): boolean => {
  // GitHub tags carry a "v" the banner does not (v0.18.0 vs 0.18.0), and both shapes reach this comparison.
  const strip = (value: string): string => value.replace(/^v/, "");
  const core = (value: string): string => strip(value).split("-")[0] as string;
  const pre = (value: string): boolean => strip(value).includes("-");
  const nextCore = core(candidate);
  const currentCore = core(installed);
  if (nextCore !== currentCore) return isNewerVersion(nextCore, currentCore);
  return !pre(candidate) && pre(installed);
};

/**
 * Whether a candidate b-line tag is newer than the installed one. b-line tags carry a release-candidate suffix
 * (v1.4.0-rc1) that the dotted comparison cannot read, so the numeric core decides first; within one core a
 * final release beats any -rcN, and a higher -rcN beats a lower one.
 */
export const isBLineNewer = (candidate: string, installed: string): boolean => {
  const split = (value: string): { core: string; rc: number } => {
    const bare = value.replace(/^v/, "");
    const suffix = /-rc(\d+)$/.exec(bare);
    if (suffix) return { core: bare.slice(0, suffix.index), rc: Number(suffix[1]) };
    return { core: bare, rc: Number.POSITIVE_INFINITY };
  };
  const next = split(candidate);
  const current = split(installed);
  if (next.core !== current.core) return isNewerVersion(next.core, current.core);
  return next.rc > current.rc;
};

/**
 * The shape engines the feed offers a newer build for: both versions known and dotted, and the offered one newer.
 * The checkout and the engine components update on their own schedules - on 2026-12-17 the checkout sat at the
 * newest app while the q4_lite engine was still 0.1.74 and the GSQ-RCO pack needed 0.1.83 - so an update must not
 * stop at "the app is current" while these are stale.
 */
export const staleStrataEngines = (check: StrataUpdateCheck): StrataUpdateCheck["shape_engines"] =>
  check.shape_engines.filter((engine) => isStale(engine.installed ?? "", engine.offered ?? ""));

/**
 * The service units that own port 8080 one at a time, read from the root helper's SERVICES map - the same
 * authority the model switcher is tested against - so an engine update stops exactly the services a switch would
 * displace and no second list can drift from the helper.
 */
export const servingUnits = async (): Promise<readonly string[]> => {
  const helper = await Bun.file(path.resolve(import.meta.dir, "../../server/usr/local/sbin/llama-model-switch")).text();
  const map = /SERVICES[^=]*=\s*\{([^}]*)\}/.exec(helper)?.[1];
  if (!map) throw new Error("Could not read the SERVICES map from server/usr/local/sbin/llama-model-switch; the helper mirror is missing or changed shape");
  const units = [...map.matchAll(/"[a-z0-9-]+":\s*"([A-Za-z0-9._-]+\.service)"/g)].map((match) => match[1]);
  if (units.length === 0) throw new Error("The helper's SERVICES map listed no service units; check the helper mirror");
  return [...new Set(units)];
};

// The CLI banner carries two versions: "strata 0.2.28 (build 0.1.75.0; python 3.14.4 at /usr/bin/python3)".
// The build number is the Control component, which has its own version from the update feed.
export const STRATA_APP_PATTERN = "^strata (\\d+(?:\\.\\d+)+)";
export const STRATA_CONTROL_PATTERN = "build (\\d+(?:\\.\\d+)+)";

export const parseStrataVersion = (pattern: string, output: string): string => {
  const match = new RegExp(pattern, "m").exec(output);
  if (!match) throw new Error(`Could not read a version from "${output}"; check it with "bun run versions"`);
  return match[1];
};

export const strataRows = (check: StrataUpdateCheck, installed: { app: string; control: string }): VersionRow[] => {
  if (!check.ok) throw new Error("Strata reported an unsuccessful update check; run `strata update --check` by hand");
  const draft: Array<Omit<VersionRow, "fresh">> = [
    { component: "app + source", installed: installed.app, newest: check.app.offered ?? installed.app },
    { component: "Control", installed: installed.control, newest: check.control.offered ?? installed.control },
  ];
  for (const engine of check.shape_engines) {
    draft.push({
      component: `${engine.shape} engine`,
      installed: engine.installed ?? "not installed",
      newest: engine.offered ?? "not offered",
    });
  }
  return draft.map((entry) => ({ ...entry, fresh: !isStale(entry.installed, entry.newest) }));
};