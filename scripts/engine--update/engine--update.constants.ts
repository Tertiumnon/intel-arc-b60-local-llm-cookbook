export type EngineId = "strata" | "llama.cpp" | "xenithium";

// Where each engine lives on the server. These are install paths, not configuration.
export const STRATA_DIR = "/models/Strata";
export const STRATA_CLI = `${STRATA_DIR}/terminal/bin/strata`;
export const XENITHIUM_DIR = "/models/Xenithium/source";
export const XENITHIUM_BRANCH = "master";
export const XENITHIUM_IMAGE = "xenithium:beta";

export const LLAMA_IMAGE = "ghcr.io/ggml-org/llama.cpp:server-intel";
export const LLAMA_PREVIOUS_IMAGE = "ghcr.io/ggml-org/llama.cpp:previous-server-intel";

// The root helper's state folders. Rollback data for a Strata update is kept on the server so
// it survives a clean checkout.
export const ROLLBACK_DIR = `${STRATA_DIR}/.cookbook-rollback`;

export const REPO_OF_ENGINE: Record<EngineId, string> = {
  strata: "Niko1221/Strata",
  "llama.cpp": "ggml-org/llama.cpp",
  xenithium: "Niluthon/Xenithium",
};

export const RELEASE_API = (repo: string): string => `https://api.github.com/repos/${repo}/releases/latest`;

export const UPDATE_FEED_TIMEOUT_SECONDS = 300;

// Strata refuses to change an engine while a model serves it and exits with this code.
export const STRATA_MODEL_RUNNING_EXIT = 7;