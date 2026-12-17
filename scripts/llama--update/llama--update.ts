#!/usr/bin/env bun
import { LLAMA_IMAGE, LLAMA_PREVIOUS_IMAGE, REPO_OF_ENGINE } from "../engine--update/engine--update.constants";
import { latestRelease } from "../engine--update/engine--update.utils";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run update:engine:llama    tag the current image as previous, then pull the newest server-intel image
//   bun run rollback:engine:llama  put the previous image back on the server-intel tag
//
// The llama-cpp unit runs ghcr.io/ggml-org/llama.cpp:server-intel by tag, so retagging is enough to
// choose which build a start uses. Pulling never touches a running container; the new image is used
// at the next switch (`bun run switch:coding`). Only one generation of "previous" is kept.

const host = sshHost();
const rollsBack = Bun.argv.includes("--rollback");

const describeImage = async (image: string): Promise<string | null> => {
  const result = await runScript(host, `docker image inspect --format '{{.Id}} {{.Created}}' ${image}`);
  return result.code === 0 ? result.output : null;
};

const rollBack = async (): Promise<void> => {
  const previous = await describeImage(LLAMA_PREVIOUS_IMAGE);
  if (!previous) throw new Error(`${LLAMA_PREVIOUS_IMAGE} does not exist on the server; it appears after "bun run update:engine:llama" ran once`);
  requireSuccess(host, await runScript(host, `docker tag ${LLAMA_PREVIOUS_IMAGE} ${LLAMA_IMAGE}`));
  console.log(`${LLAMA_IMAGE} now points at the previous image (${previous}). Verify with: bun run versions.`);
};

const pull = async (): Promise<void> => {
  const release = await latestRelease(REPO_OF_ENGINE["llama.cpp"]);
  const before = await describeImage(LLAMA_IMAGE);
  console.log(`Newest upstream llama.cpp release is ${release.tag_name} (${release.published_at.slice(0, 10)}).`);
  if (before) {
    requireSuccess(host, await runScript(host, `docker tag ${LLAMA_IMAGE} ${LLAMA_PREVIOUS_IMAGE}`));
    console.log(`Previous build kept as ${LLAMA_PREVIOUS_IMAGE}: ${before}`);
  } else {
    console.log("No server-intel image on the server yet, so there is nothing to keep back.");
  }
  console.log(requireSuccess(host, await runScript(host, `docker pull --quiet ${LLAMA_IMAGE}`)));
  console.log(`Pulled. The llama-cpp service still runs the old build until the next switch. Undo with: bun run rollback:engine:llama.`);
};

await cli(async () => {
  if (rollsBack) await rollBack();
  else await pull();
});