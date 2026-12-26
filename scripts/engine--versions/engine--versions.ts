#!/usr/bin/env bun
import {
  ARCIS_IMAGE_SUFFIX,
  BLINE_DIR,
  INFERZERO_DIR,
  LLAMA_IMAGE,
  REPO_OF_ENGINE,
  STRATA_CLI,
  STRATA_DIR,
  XENITHIUM_BRANCH,
  XENITHIUM_DIR,
  XESERVE_BIN,
  XESERVE_DIR,
} from "../engine--update/engine--update.constants";
import {
  arcisBareVersion,
  arcisRunnerTags,
  isBLineNewer,
  isNewerVersion,
  isXeServeNewer,
  latestRelease,
  parseInferzeroRelease,
  parseStrataVersion,
  parseXeserveVersion,
  strataRows,
  STRATA_APP_PATTERN,
  STRATA_CONTROL_PATTERN,
} from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import type { StrataUpdateCheck, VersionRow } from "../engine--update/engine--update.types";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run versions            read-only report: what is installed on the server and what is newest upstream
//
// Nothing here changes the server: it reads git metadata, the Strata CLI and its update feed,
// Docker image metadata, and GitHub release pages. No service is started, stopped or restarted.

const host = sshHost();

const row = (engine: string, entry: VersionRow): void =>
  console.log(`${engine.padEnd(11)} ${entry.component.padEnd(16)} ${entry.installed} -> ${entry.newest}${entry.fresh ? "" : "   UPDATE"}`);

const strataReport = async (): Promise<void> => {
  const tag = requireSuccess(host, await runScript(host, `git -C ${STRATA_DIR} describe --tags`)).trim();
  const banner = requireSuccess(host, await runScript(host, `${STRATA_CLI} --version`)).trim();
  const check = JSON.parse((await runScript(host, `${STRATA_CLI} update --check --output json`)).stdout) as StrataUpdateCheck;
  console.log(`Strata source checkout ${tag} at ${STRATA_DIR}`);
  const installed = {
    app: parseStrataVersion(STRATA_APP_PATTERN, banner),
    control: parseStrataVersion(STRATA_CONTROL_PATTERN, banner),
  };
  for (const entry of strataRows(check, installed)) row("Strata", entry);
};

const llamaReport = async (): Promise<void> => {
  const release = await latestRelease(REPO_OF_ENGINE["llama.cpp"]);
  const image = await runScript(host, `docker image inspect --format '{{.Id}} {{.Created}}' ${LLAMA_IMAGE}`);
  const built = image.code === 0 ? image.output.split(" ")[1].slice(0, 10) : "";
  const stale = built !== "" && built < release.published_at.slice(0, 10) ? "   UPDATE" : "";
  console.log(`llama.cpp   image       ${built ? `built ${built}` : "not pulled yet"}; newest upstream ${release.tag_name} (${release.published_at.slice(0, 10)})${stale}`);
};

const xenithiumReport = async (): Promise<void> => {
  const release = await latestRelease(REPO_OF_ENGINE.xenithium);
  const head = requireSuccess(host, await runScript(host, `git -C ${XENITHIUM_DIR} log -1 --format='%h %cd' --date=short`)).trim();
  const remote = requireSuccess(host, await runScript(host, `git -C ${XENITHIUM_DIR} ls-remote origin refs/heads/${XENITHIUM_BRANCH}`))
    .split("\t")[0]
    ?.slice(0, 7);
  if (!remote) throw new Error(`Could not read origin/${XENITHIUM_BRANCH} on the server; check the network and the clone at ${XENITHIUM_DIR}`);
  const behind = head.startsWith(remote) ? "" : "   UPDATE (origin has newer commits)";
  console.log(`Xenithium   source      ${head}; origin/${XENITHIUM_BRANCH} is ${remote}; newest release ${release.tag_name} (${release.published_at.slice(0, 10)})${behind}`);
};

const xeserveReport = async (): Promise<void> => {
  const release = await latestRelease(REPO_OF_ENGINE["xe-serve"]);
  const checkout = requireSuccess(host, await runScript(host, `git -C ${XESERVE_DIR} describe --tags`)).trim();
  const installed = parseXeserveVersion(requireSuccess(host, await runScript(host, `${XESERVE_BIN} --version`)));
  const stale = isXeServeNewer(release.tag_name.replace(/^v/, ""), installed.version) ? "   UPDATE" : "";
  console.log(`xe-serve    checkout    ${checkout}; installed ${installed.version} (kernel pack ${installed.kernelPack}); newest upstream ${release.tag_name} (${release.published_at.slice(0, 10)})${stale}`);
};

const inferzeroReport = async (): Promise<void> => {
  const release = await latestRelease(REPO_OF_ENGINE.inferzero);
  const link = await runScript(host, `readlink ${INFERZERO_DIR}/current 2>/dev/null || true`);
  const installed = parseInferzeroRelease(link.output.trim().split("/").pop() ?? "");
  const stale = installed && isNewerVersion(release.tag_name, installed.tag) ? "   UPDATE" : "";
  console.log(
    `inferzero    engine      ${installed ? `${installed.tag} (commit ${installed.sha})` : "not installed"}; newest upstream ${release.tag_name} (${release.published_at.slice(0, 10)})${stale}`,
  );
};

const bLineReport = async (): Promise<void> => {
  const release = await latestRelease(REPO_OF_ENGINE["b-line"]);
  const installed = requireSuccess(host, await runScript(host, `git -C ${BLINE_DIR} describe --tags`)).trim();
  const head = requireSuccess(host, await runScript(host, `git -C ${BLINE_DIR} log -1 --format='%h %cd' --date=short`)).trim();
  const stale = isBLineNewer(release.tag_name, installed) ? "   UPDATE" : "";
  console.log(`b-line      source      ${installed} (${head}); newest upstream ${release.tag_name} (${release.published_at.slice(0, 10)})${stale}`);
};

const arcisReport = async (): Promise<void> => {
  const release = await latestRelease(REPO_OF_ENGINE.arcis);
  const newest = `${release.tag_name.replace(/^v/, "")}${ARCIS_IMAGE_SUFFIX}`;
  const tags = await arcisRunnerTags(host);
  const installed = tags.length === 1 ? tags[0] : tags.length > 1 ? `mixed (${tags.join(", ")})` : null;
  const stale = installed && tags.length === 1 && isNewerVersion(release.tag_name.replace(/^v/, ""), arcisBareVersion(installed)) ? "   UPDATE" : "";
  console.log(`arcis       image       ${installed ?? "not installed"}; newest upstream ${newest} (${release.published_at.slice(0, 10)})${stale}`);
};

await cli(async () => {
  await strataReport();
  await llamaReport();
  await xenithiumReport();
  await xeserveReport();
  await inferzeroReport();
  await arcisReport();
  await bLineReport();
  console.log(
    "\nUpdate with: bun run update:engine:strata | update:engine:llama | update:engine:xenithium | update:engine:xe-serve | update:engine:inferzero | update:engine:arcis | update:engine:b-line. " +
      "Undo with: bun run rollback:engine:strata | rollback:engine:llama | rollback:engine:xe-serve | rollback:engine:inferzero | rollback:engine:arcis | rollback:engine:b-line.",
  );
});