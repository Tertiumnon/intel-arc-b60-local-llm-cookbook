import type { EngineId } from "./engine--update.types";

// Where each engine lives on the server. These are install paths, not configuration.
export const STRATA_DIR = "/models/Strata";
export const STRATA_CLI = `${STRATA_DIR}/terminal/bin/strata`;
export const XENITHIUM_DIR = "/models/Xenithium/source";
export const XENITHIUM_BRANCH = "master";
export const XENITHIUM_IMAGE = "xenithium:beta";

// xe-serve is installed from a Git checkout: every runner execs the symlinked binary below, so moving that symlink is
// the whole engine swap. $HOME is expanded by the shell these constants are interpolated into, never by TypeScript.
export const XESERVE_DIR = "/models/xe-serve/source";
export const XESERVE_BIN = "$HOME/.local/bin/xe-serve";
export const XESERVE_BUILD = `${XESERVE_DIR}/build`;
export const XESERVE_KERNELS = `${XESERVE_DIR}/kernels`;
export const XESERVE_SERVICE = "xe-serve.service";
// Rollback data lives next to the checkout, as with Strata, so a clean checkout cannot take it with it.
export const XESERVE_ROLLBACK_DIR = "/models/xe-serve/.cookbook-rollback";

// inferzero is installed from release tarballs: every runner execs `current/bin/serverz`, so the `current` symlink
// is the whole engine swap. Rollback state is the symlink target plus the release dir it named.
export const INFERZERO_DIR = "/models/inferzero";
export const INFERZERO_ROLLBACK_DIR = `${INFERZERO_DIR}/.cookbook-rollback`;

// arcis (urakozz/intel-arc-inference-server) is installed as a Docker image: the runner scripts under /models/arcis
// name the image tag, and that tag is the only place the installed engine version is recorded. An update pulls the
// new image and rewrites the image references in the runners; the old image stays on the server and a pull never
// touches a running container, so - unlike the symlink engines - no serving unit is stopped. This host is a B60, and
// upstream publishes the -bmg-g21 build for it (docs/01-hardware.md); from v1.14.0 the engine's hardware check names
// 0xe211 CardSupport::Full, but the build line is the one for this card either way.
export const ARCIS_DIR = "/models/arcis";
export const ARCIS_ROLLBACK_DIR = `${ARCIS_DIR}/.cookbook-rollback`;
export const ARCIS_IMAGE = "urakozz/intel-arc-inference-server";
export const ARCIS_IMAGE_SUFFIX = "-bmg-g21";

// b-line (nxtlvlyt/b-line) is a Xenithium fork built natively: the checkout under /models/b-line/source has a
// CMake build in build/ whose xenithium-server binary the runner execs directly. An update moves the checkout
// to a release tag and rebuilds that one binary with scripts/build-host.sh. Rollback state is the whole build
// directory plus the commit that was live, saved under /models/b-line/.cookbook-rollback/ before the rebuild.
export const BLINE_DIR = "/models/b-line/source";
export const BLINE_BUILD = `${BLINE_DIR}/build`;
export const BLINE_ROLLBACK_DIR = "/models/b-line/.cookbook-rollback";

export const LLAMA_IMAGE = "ghcr.io/ggml-org/llama.cpp:server-intel";
export const LLAMA_PREVIOUS_IMAGE = "ghcr.io/ggml-org/llama.cpp:previous-server-intel";

// The root helper's state folders. Rollback data for a Strata update is kept on the server so
// it survives a clean checkout.
export const ROLLBACK_DIR = `${STRATA_DIR}/.cookbook-rollback`;

export const REPO_OF_ENGINE: Record<EngineId, string> = {
  strata: "Niko1221/Strata",
  "llama.cpp": "ggml-org/llama.cpp",
  xenithium: "Niluthon/Xenithium",
  "xe-serve": "SergiioB/xe-serve",
  inferzero: "rizagp/inferzero",
  arcis: "urakozz/intel-arc-inference-server",
  "b-line": "nxtlvlyt/b-line",
};

export const RELEASE_API = (repo: string): string => `https://api.github.com/repos/${repo}/releases/latest`;

export const UPDATE_FEED_TIMEOUT_SECONDS = 300;

// Strata refuses to change an engine while a model serves it and exits with this code.
export const STRATA_MODEL_RUNNING_EXIT = 7;