import path from "node:path";
import { RELEASE_API } from "./engine--update.constants";
import type { GitHubRelease, RemoteResult, StrataUpdateCheck, VersionRow } from "./engine--update.types";

export const required = (name: string): string => {
  const value = Bun.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the root .env (copy .env.example to .env)`);
  return value;
};

export const sshHostOrThrow = (): string => {
  const host = required("AI_SSH_HOST");
  if (!/^[A-Za-z0-9._-]+$/.test(host)) throw new Error(`AI_SSH_HOST must be an SSH config alias, got "${host}"`);
  return host;
};

// Commands stop at the first problem and print what to do about it, not a stack trace.
export const cli = async (main: () => Promise<void>): Promise<void> => {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
};

export const runOnServer = async (host: string, script: string): Promise<RemoteResult> => {
  const child = Bun.spawn(["ssh", "-o", "BatchMode=yes", host, "bash", "-s"], {
    stdin: new TextEncoder().encode(script),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const code = await child.exited;
  return { code, output: `${out}${err}`.trimEnd() };
};

export const requireSuccess = (host: string, result: RemoteResult): string => {
  if (result.code !== 0) throw new Error(`Command failed on ${host} (exit ${result.code}):\n${result.output}`);
  return result.output;
};

export const latestRelease = async (repo: string): Promise<GitHubRelease> => {
  const response = await fetch(RELEASE_API(repo), { headers: { Accept: "application/vnd.github+json" } });
  if (!response.ok) throw new Error(`GitHub returned ${response.status} for the latest release of ${repo}; check the tag by hand`);
  const release = (await response.json()) as Partial<GitHubRelease>;
  if (!release.tag_name || !release.published_at) throw new Error(`GitHub sent no tag for ${repo}; the release lookup is broken`);
  return release as GitHubRelease;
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
  requireSuccess(host, await runOnServer(host, script));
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
  requireSuccess(host, await runOnServer(host, script));
  // The tag gets its own call: runOnServer appends stderr after stdout, and git writes its
  // fetch/checkout messages to stderr, so the last line of a combined script would be one of those.
  const tag = requireSuccess(host, await runOnServer(host, `git -C ${dir} describe --tags`)).trim();
  if (!/^v?\d/.test(tag)) throw new Error(`Could not read a tag for ${dir} after moving to ${branch}; check it by hand: ssh <host> git -C ${dir} describe --tags`);
  return tag;
};

// A component whose installed version the feed cannot tell us about is left alone: printing
// "UPDATE" for it would be a guess.
export const isStale = (installed: string, newest: string): boolean =>
  DOTTED_VERSION.test(installed) && DOTTED_VERSION.test(newest) && isNewerVersion(newest, installed);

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