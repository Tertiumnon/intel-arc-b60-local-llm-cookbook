#!/usr/bin/env bun
import { ROLLBACK_DIR, STRATA_CLI, STRATA_DIR } from "../engine--update/engine--update.constants";
import { cli, requireSuccess, runOnServer, sshHostOrThrow } from "../engine--update/engine--update.utils";

// Usage:
//   bun run rollback:engine:strata   put back the Strata version and configs the last update replaced
//
// Restores the Git tag recorded by `bun run update:engine:strata`, copies the saved run configs and JSON
// files back over the checkout, and switches the engine back with `strata components rollback`
// (an engine switch between versions already installed; nothing is downloaded). It does not start
// or restart any service: print the printed restart line yourself when the server is idle.

const host = sshHostOrThrow();

const latestStateDir = async (): Promise<string> => {
  const listing = await runOnServer(host, `ls -1 ${ROLLBACK_DIR} 2>/dev/null | sort | tail -1`);
  const dir = listing.code === 0 ? listing.output.trim() : "";
  if (!dir) throw new Error(`No rollback state under ${ROLLBACK_DIR}; it appears only after "bun run update:engine:strata" has run once`);
  return `${ROLLBACK_DIR}/${dir}`;
};

const restore = async (dir: string): Promise<string> => {
  const script = [
    "set -euo pipefail",
    `tag=$(cat "${dir}/tag.txt")`,
    `cd ${STRATA_DIR}`,
    `git checkout --detach "$tag"`,
    `find "${dir}/configs" -maxdepth 1 -type f -exec cp -a {} ${STRATA_DIR}/ ';'`,
    `echo "$tag"`,
  ].join("\n");
  const output = requireSuccess(host, await runOnServer(host, script));
  const tag = output.trim().split("\n").pop();
  if (!tag) throw new Error(`Could not read the saved tag from ${dir}/tag.txt; the rollback folder looks empty`);
  return tag;
};

const rollbackEngine = async (): Promise<void> => {
  const result = await runOnServer(host, `${STRATA_CLI} components rollback`);
  if (result.code !== 0) {
    throw new Error(`Strata could not switch the engine back (exit ${result.code}); stop the strata service and run this command again:\n${result.output}`);
  }
  console.log(result.output);
};

await cli(async () => {
  const dir = await latestStateDir();
  const tag = await restore(dir);
  await rollbackEngine();
  console.log(`\nRestored ${tag} from ${dir}. Restart the serving model when the server is idle: ssh <host> 'sudo systemctl restart strata'.`);
});