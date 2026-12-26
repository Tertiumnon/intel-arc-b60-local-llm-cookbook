import { afterEach, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { helper, offline, refusal, type HelperPatch } from "../helper/helper";

const XENITHIUM_RUNNER = `#!/usr/bin/env bash
set -euo pipefail
export XEN_MODEL=/models/xenithium/qwen38-27b-w4a16
export XEN_SERVED_NAME=qwen38-27b-w4a16
export XEN_TP=1
export XEN_SLOTS=1
export XEN_CONTEXT=65536
export XEN_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export XEN_CONTEXT="$1"; fi
exec /models/Xenithium/scripts/start-server.sh "$@"
`;

const XESERVE_RUNNER = `#!/usr/bin/env bash
set -euo pipefail
export XES_MODEL=/models/xe-serve/models/Qwen4-35B-A3B-exl3-3.65
export XES_SERVED_NAME=qwen4-35b-exl3-3.65
export XES_CONTEXT=65536
export XES_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export XES_CONTEXT="$1"; fi
exec /home/ai/.local/bin/xe-serve serve --model "$XES_MODEL" --port 8080
`;

const ARCIS_RUNNER = `#!/usr/bin/env bash
set -euo pipefail
export ARCIS_REPO=urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ
export ARCIS_CACHE=/models/.hf-cache/hub/models--urakozz--Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ
export ARCIS_SERVED_NAME=qwen4-35b-w4a16
export ARCIS_CONTEXT=32768
export ARCIS_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export ARCIS_CONTEXT="$1"; fi
exec docker run --rm -p 8080:8000 urakozz/intel-arc-inference-server:1.9.1 "$ARCIS_REPO" --max-len "$ARCIS_CONTEXT"
`;

// inferzero is the one runner engine whose checkpoint is a GGUF file, not a directory, so its fixture writes a file.
const INFERZERO_RUNNER = `#!/usr/bin/env bash
set -euo pipefail
export INFERZERO_MODEL=/models/inferzero/models/Qwen4-35B-A3B-UD-IQ4_XS.gguf
export INFERZERO_SERVED_NAME=Qwen4-35B-A3B-UD-IQ4_XS
export INFERZERO_CONTEXT=131072
export INFERZERO_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then INFERZERO_CONTEXT="$1"; fi
exec /models/inferzero/current/bin/serverz --model "$INFERZERO_MODEL" --ctx "$INFERZERO_CONTEXT" --port 8080 --host 0.0.0.0 --no-webui --mtp
`;

let root = "";

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = "";
});

/** A temporary tree standing in for /models and /etc/systemd/system, plus the patches that point the helper at it. */
const tree = (service: string): HelperPatch[] => {
  root = mkdtempSync(path.join(tmpdir(), "llama-model-switch-"));
  return [...offline(root), { name: "units", kind: "return", value: [`${service}.service`] }];
};

/** Writes the runner, its checkpoint directory and the unit the helper rewrites, the way the suites did by hand. */
const install = (folder: string, tag: string, runner: string, checkpoint: string | null, execStart: string): void => {
  mkdirSync(path.join(root, "models", folder), { recursive: true });
  writeFileSync(path.join(root, "models", folder, `run-${tag}.sh`), runner, { mode: 0o755 });
  if (checkpoint) mkdirSync(path.join(root, "models", checkpoint), { recursive: true });
};

const unitText = (service: string): string => readFileSync(path.join(root, `${service}.service`), "utf8");

const writeUnit = (service: string, execStart: string): void => {
  writeFileSync(path.join(root, `${service}.service`), execStart);
};

const switchTo = async (service: string, args: string[], patches: HelperPatch[]): Promise<string> => {
  const result = await helper({ patches, call: { name: "select", args: [service, args] } });
  if (!result.ok) throw new Error(`select refused unexpectedly: ${result.error}`);
  return result.stdout;
};

const xenithium = (runner: string = XENITHIUM_RUNNER): HelperPatch[] => {
  const patches = tree("xenithium");
  writeUnit("xenithium", "ExecStart=/models/Xenithium/run-xenithium.sh\n");
  install("Xenithium", "qwen38-27b-w4a16", runner, "xenithium/qwen38-27b-w4a16", "");
  return patches;
};

const xeServe = (options: { runner?: string; checkpoint?: boolean; execStart?: string } = {}): HelperPatch[] => {
  const patches = tree("xe-serve");
  writeUnit("xe-serve", options.execStart ?? "ExecStart=/models/xe-serve/run-some-other-runner.sh\n");
  install("xe-serve", "qwen4-35b-exl3-3.65", options.runner ?? XESERVE_RUNNER, options.checkpoint === false ? null : "xe-serve/models/Qwen4-35B-A3B-exl3-3.65", "");
  return patches;
};

const arcis = (options: { runner?: string; checkpoint?: boolean; execStart?: string } = {}): HelperPatch[] => {
  const patches = tree("arcis");
  writeUnit("arcis", options.execStart ?? "ExecStart=/models/arcis/run-qwen4-35b-w4a16.sh\n");
  install("arcis", "qwen4-35b-w4a16", options.runner ?? ARCIS_RUNNER, options.checkpoint === false ? null : ".hf-cache/hub/models--urakozz--Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ", "");
  return patches;
};

const inferzero = (options: { runner?: string; checkpoint?: boolean; execStart?: string } = {}): HelperPatch[] => {
  const patches = tree("inferzero");
  writeUnit("inferzero", options.execStart ?? "ExecStart=/models/inferzero/run-inferzero.sh\n");
  mkdirSync(path.join(root, "models", "inferzero", "models"), { recursive: true });
  writeFileSync(path.join(root, "models", "inferzero", "run-qwen4-35b.sh"), options.runner ?? INFERZERO_RUNNER, { mode: 0o755 });
  if (options.checkpoint !== false) writeFileSync(path.join(root, "models", "inferzero", "models", "Qwen4-35B-A3B-UD-IQ4_XS.gguf"), "", { mode: 0o644 });
  return patches;
};

test("xenithium: the switch points the unit at the installed runner", async () => {
  await switchTo("xenithium", ["qwen38-27b-w4a16"], xenithium());
  expect(unitText("xenithium")).toContain(`ExecStart=${path.join(root, "models", "Xenithium", "run-qwen38-27b-w4a16.sh")} 65536`);
});

test("xenithium: a runner default off the ladder is refused with guidance", async () => {
  const message = await refusal({
    patches: xenithium(XENITHIUM_RUNNER.replace("export XEN_CONTEXT=65536\n", "export XEN_CONTEXT=49152\n")),
    call: { name: "select", args: ["xenithium", ["qwen38-27b-w4a16"]] },
  });
  expect(message).toContain("context must be one of 32768, 65536, 131072, 262144");
  expect(message).toContain("runner default is 49152");
});

test("xenithium: another listed context reaches the unit as a runner argument", async () => {
  await switchTo("xenithium", ["qwen38-27b-w4a16", "131072"], xenithium());
  expect(unitText("xenithium")).toContain("run-qwen38-27b-w4a16.sh 131072");
  expect(unitText("xenithium")).not.toContain("131072 131072");
});

test("xenithium: a context above the runner ceiling is refused", async () => {
  const message = await refusal({
    patches: xenithium(),
    call: { name: "select", args: ["xenithium", ["qwen38-27b-w4a16", "262144"]] },
  });
  expect(message).toContain("serves up to 131072 tokens");
});

test("xenithium: an off-ladder context is refused", async () => {
  const message = await refusal({
    patches: xenithium(),
    call: { name: "select", args: ["xenithium", ["qwen38-27b-w4a16", "49152"]] },
  });
  expect(message).toContain("context must be one of 32768, 65536, 131072, 262144");
});

test("xenithium: a runner without a ceiling serves only its own context", async () => {
  const message = await refusal({
    patches: xenithium(XENITHIUM_RUNNER.replace("export XEN_MAX_CONTEXT=131072\n", "")),
    call: { name: "select", args: ["xenithium", ["qwen38-27b-w4a16", "131072"]] },
  });
  expect(message).toContain("serves up to 65536 tokens");
});

test("xenithium: a missing runner names the file to install", async () => {
  const patches = tree("xenithium");
  writeUnit("xenithium", "ExecStart=/models/Xenithium/run-xenithium.sh\n");
  const message = await refusal({ patches, call: { name: "select", args: ["xenithium", ["flint-int4"]] } });
  expect(message).toContain("run-flint-int4.sh");
});

test("xenithium: a runner tag cannot escape the models folder", async () => {
  const result = await helper({
    patches: xenithium(),
    call: { name: "select", args: ["xenithium", ["../../etc/passwd"]] },
  });
  expect(result.ok).toBe(false);
  expect(result.errorType).toBe("ValueError");
});

test("xe-serve: the switch points the unit at the installed runner", async () => {
  await switchTo("xe-serve", ["qwen4-35b-exl3-3.65"], xeServe());
  expect(unitText("xe-serve")).toContain(`ExecStart=${path.join(root, "models", "xe-serve", "run-qwen4-35b-exl3-3.65.sh")} 65536`);
});

test("xe-serve: a unit that already carries a context is rewritten", async () => {
  // 2026-12-15: the first runner was created by hand with its context in ExecStart, and the hand-written unit kept
  // it, so the rewrite matched nothing and every switch died with "has no runner ExecStart".
  await switchTo("xe-serve", ["qwen4-35b-exl3-3.65", "131072"], xeServe({ execStart: "ExecStart=/models/xe-serve/run-qwen4-35b-exl3-3.65.sh 65536\n" }));
  expect(unitText("xe-serve")).toContain(`ExecStart=${path.join(root, "models", "xe-serve", "run-qwen4-35b-exl3-3.65.sh")} 131072`);
  expect(unitText("xe-serve")).not.toContain(" 65536");
});

test("xe-serve: a runner default off the ladder is refused with guidance", async () => {
  const message = await refusal({
    patches: xeServe({ runner: XESERVE_RUNNER.replace("export XES_CONTEXT=65536\n", "export XES_CONTEXT=49152\n") }),
    call: { name: "select", args: ["xe-serve", ["qwen4-35b-exl3-3.65"]] },
  });
  expect(message).toContain("runner default is 49152");
});

test("xe-serve: a context above the runner ceiling is refused", async () => {
  const message = await refusal({
    patches: xeServe(),
    call: { name: "select", args: ["xe-serve", ["qwen4-35b-exl3-3.65", "262144"]] },
  });
  expect(message).toContain("XES_MAX_CONTEXT");
});

test("xe-serve: a missing runner names the install guide", async () => {
  const patches = xeServe();
  rmSync(path.join(root, "models", "xe-serve", "run-qwen4-35b-exl3-3.65.sh"), { force: true });
  const message = await refusal({ patches, call: { name: "select", args: ["xe-serve", ["qwen4-35b-exl3-3.65"]] } });
  expect(message).toContain("content/code_generation/INSTALL.md");
});

test("xe-serve: a runner without a checkpoint is refused", async () => {
  const result = await helper({
    patches: xeServe({ checkpoint: false }),
    call: { name: "select", args: ["xe-serve", ["qwen4-35b-exl3-3.65"]] },
  });
  expect(result.ok).toBe(false);
  expect(result.errorType).toBe("FileNotFoundError");
});

test("xe-serve: a runner tag cannot escape the models folder", async () => {
  const result = await helper({
    patches: xeServe(),
    call: { name: "select", args: ["xe-serve", ["../../etc/passwd"]] },
  });
  expect(result.ok).toBe(false);
  expect(result.errorType).toBe("ValueError");
});

test("arcis: the switch points the unit at the installed runner", async () => {
  await switchTo("arcis", ["qwen4-35b-w4a16"], arcis());
  expect(unitText("arcis")).toContain(`ExecStart=${path.join(root, "models", "arcis", "run-qwen4-35b-w4a16.sh")} 32768`);
});

test("arcis: a unit that already carries a context is rewritten", async () => {
  // Same trap as xe-serve: the hand-written unit keeps the context of the last switch, so the rewrite has to match
  // the form with the number on it as well as the bare one.
  await switchTo("arcis", ["qwen4-35b-w4a16", "131072"], arcis({ execStart: "ExecStart=/models/arcis/run-qwen4-35b-w4a16.sh 32768\n" }));
  expect(unitText("arcis")).toContain(`ExecStart=${path.join(root, "models", "arcis", "run-qwen4-35b-w4a16.sh")} 131072`);
  expect(unitText("arcis")).not.toContain(" 32768");
});

test("arcis: a context above the runner ceiling is refused", async () => {
  const message = await refusal({
    patches: arcis(),
    call: { name: "select", args: ["arcis", ["qwen4-35b-w4a16", "262144"]] },
  });
  expect(message).toContain("ARCIS_MAX_CONTEXT");
});

test("arcis: a runner default off the ladder is refused with guidance", async () => {
  const message = await refusal({
    patches: arcis({ runner: ARCIS_RUNNER.replace("export ARCIS_CONTEXT=32768\n", "export ARCIS_CONTEXT=49152\n") }),
    call: { name: "select", args: ["arcis", ["qwen4-35b-w4a16"]] },
  });
  expect(message).toContain("runner default is 49152");
});

test("arcis: a missing runner names the install guide", async () => {
  const patches = arcis();
  rmSync(path.join(root, "models", "arcis", "run-qwen4-35b-w4a16.sh"), { force: true });
  const message = await refusal({ patches, call: { name: "select", args: ["arcis", ["qwen4-35b-w4a16"]] } });
  expect(message).toContain("content/code_generation/INSTALL.md");
});

test("arcis: a runner without a downloaded checkpoint is refused", async () => {
  // The engine never downloads: a switch that starts an empty cache would only burn a load cycle.
  const result = await helper({
    patches: arcis({ checkpoint: false }),
    call: { name: "select", args: ["arcis", ["qwen4-35b-w4a16"]] },
  });
  expect(result.ok).toBe(false);
  expect(result.errorType).toBe("FileNotFoundError");
});

test("arcis: the id printed after a switch is the one the server serves", async () => {
  // The client writes MODEL_ID into .env and the VS Code provider, so printing the runner's guess would leave every
  // request asking for a model the engine does not list.
  const patches: HelperPatch[] = [
    ...arcis(),
    { name: "wait_service", kind: "return", value: "urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ" },
  ];
  const printed = await switchTo("arcis", ["qwen4-35b-w4a16"], patches);
  expect(printed).toContain("MODEL_ID=urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ");
  expect(printed).not.toContain("MODEL_ID=qwen4-35b-w4a16");
});

test("arcis: a runner tag cannot escape the models folder", async () => {
  const result = await helper({
    patches: arcis(),
    call: { name: "select", args: ["arcis", ["../../etc/passwd"]] },
  });
  expect(result.ok).toBe(false);
  expect(result.errorType).toBe("ValueError");
});

test("the removed arc-lab engine is not in the service map", async () => {
  // Its unit and weights were deleted on 2026-12-14; a stale key would start a unit that is gone.
  const services = await helper({ attr: "SERVICES" });
  if (!services.ok) throw new Error(`The helper exposes no service map: ${services.error}`);
  const map = services.value as Record<string, string>;
  expect(map["arc-lab"]).toBeUndefined();
  expect(Object.values(map)).not.toContain("arc-llm-lab.service");
  expect(map["arcis"]).toBe("arcis.service");
});

test("xenithium is ready once its model list names it", async () => {
  // Its /health is a bare 200 with no body; a second urlopen call would exhaust this one-element list.
  const result = await helper({
    patches: [
      { name: "unit_state", kind: "return", value: true },
      { name: "urlopen", kind: "sequence", value: [{ data: [{ id: "qwen38-27b-w4a16" }] }] },
    ],
    call: { name: "wait_service", args: ["xenithium", "qwen38-27b-w4a16", 5] },
  });
  expect(result.value).toBe("qwen38-27b-w4a16");
  expect(result.calls).toEqual(["http://127.0.0.1:8080/v1/models"]);
});

test("xe-serve is ready once its model list names it", async () => {
  // It has no /health at all, so the listing is the whole check and must be the only request made.
  const result = await helper({
    patches: [
      { name: "unit_state", kind: "return", value: true },
      { name: "urlopen", kind: "sequence", value: [{ data: [{ id: "qwen4-35b-exl3-3.65" }] }] },
    ],
    call: { name: "wait_service", args: ["xe-serve", "qwen4-35b-exl3-3.65", 5] },
  });
  expect(result.value).toBe("qwen4-35b-exl3-3.65");
  expect(result.calls).toEqual(["http://127.0.0.1:8080/v1/models"]);
});

test("b-line is ready once its model list names it", async () => {
  // A Xenithium fork: its /health is a bare 200 with no body, so the listing is the whole check and must be the
  // only request made. Before 2026-12-26 b-line fell through to a health check its parent never satisfies, and a
  // switch waited out its full timeout on a server the journal showed already serving.
  const result = await helper({
    patches: [
      { name: "unit_state", kind: "return", value: true },
      { name: "urlopen", kind: "sequence", value: [{ data: [{ id: "muse" }] }] },
    ],
    call: { name: "wait_service", args: ["b-line", "muse", 5] },
  });
  expect(result.value).toBe("muse");
  expect(result.calls).toEqual(["http://127.0.0.1:8080/v1/models"]);
});

test("arcis is ready on its own health id and serves that id", async () => {
  // 2026-12-15: b70-serve names the model after the repo id it was started with, so the runner's served name is never
  // in /v1/models. Health carries the id; the listing only has to agree with it.
  const result = await helper({
    patches: [
      { name: "unit_state", kind: "return", value: true },
      {
        name: "urlopen",
        kind: "sequence",
        value: [{ status: "ok", model: "urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ" }, { data: [{ id: "urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ" }] }],
      },
    ],
    call: { name: "wait_service", args: ["arcis", "qwen4-35b-w4a16", 5] },
  });
  expect(result.value).toBe("urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ");
  expect(result.calls).toEqual(["http://127.0.0.1:8080/health", "http://127.0.0.1:8080/v1/models"]);
});

test("inferzero is ready once its model list names it", async () => {
  // Its /health carries status ok without a "loaded" field, so the listing is the whole check and must be the only
  // request made.
  const result = await helper({
    patches: [
      { name: "unit_state", kind: "return", value: true },
      { name: "urlopen", kind: "sequence", value: [{ data: [{ id: "Qwen4-35B-A3B-UD-IQ4_XS" }] }] },
    ],
    call: { name: "wait_service", args: ["inferzero", "Qwen4-35B-A3B-UD-IQ4_XS", 5] },
  });
  expect(result.value).toBe("Qwen4-35B-A3B-UD-IQ4_XS");
  expect(result.calls).toEqual(["http://127.0.0.1:8080/v1/models"]);
});

test("inferzero: the id printed after a switch is the one the server serves", async () => {
  // The client writes MODEL_ID into .env and the VS Code provider, so it must be the served id, not the tag.
  const patches: HelperPatch[] = [
    ...inferzero(),
    { name: "wait_service", kind: "return", value: "Qwen3.5-4B-UD-Q4_K_XL" },
  ];
  const printed = await switchTo("inferzero", ["qwen4-35b"], patches);
  expect(printed).toContain("MODEL_ID=Qwen3.5-4B-UD-Q4_K_XL");
  expect(printed).not.toContain("MODEL_ID=qwen4-35b");
});

test("a unit that dies during startup reports the engine's reason, not only the exit", async () => {
  // 2026-12-21: three switches to Muse Glimmer ended in "xe-serve.service stopped during startup" while the engine had
  // printed "Unsupported model_type 'muse_glimmer'" to the journal a minute earlier. The switch reads that journal.
  const reason = "Error: Unsupported model_type 'muse_glimmer' (fail-closed DNR-014). Supported families: qwen3_5.";
  const message = await refusal({
    patches: [
      { name: "unit_state", kind: "return", value: false },
      { name: "unit_failures", kind: "return", value: reason },
    ],
    call: { name: "wait_service", args: ["xe-serve", "muse-glimmer-30b-int4", 5] },
  });
  expect(message).toContain("xe-serve.service stopped during startup");
  expect(message).toContain(reason);
  expect(message).toContain("restored the previous units");
});

test("arcis keeps waiting when health names a model the listing does not carry", async () => {
  // A stale process answering on the port must not be taken for the model this switch asked for.
  const result = await helper({
    patches: [
      { name: "unit_state", kind: "return", value: true },
      { name: "urlopen", kind: "sequence", value: [{ status: "ok", model: "something-else" }, { data: [{ id: "other" }] }] },
      { name: "time.sleep", kind: "raise", value: { type: "TimeoutError", message: "still waiting for the model" } },
    ],
    call: { name: "wait_service", args: ["arcis", "qwen4-35b-w4a16", 5] },
  });
  expect(result.ok).toBe(false);
  expect(result.error).toContain("still waiting for the model");
  expect(result.calls).toEqual(["http://127.0.0.1:8080/health", "http://127.0.0.1:8080/v1/models"]);
});

test("inferzero: the switch points the unit at the installed runner", async () => {
  await switchTo("inferzero", ["qwen4-35b"], inferzero());
  expect(unitText("inferzero")).toContain(`ExecStart=${path.join(root, "models", "inferzero", "run-qwen4-35b.sh")} 131072`);
});

test("inferzero: a unit that already carries a context is rewritten", async () => {
  await switchTo("inferzero", ["qwen4-35b", "65536"], inferzero({ execStart: "ExecStart=/models/inferzero/run-qwen4-35b.sh 131072\n" }));
  expect(unitText("inferzero")).toContain(`ExecStart=${path.join(root, "models", "inferzero", "run-qwen4-35b.sh")} 65536`);
  expect(unitText("inferzero")).not.toContain(" 131072");
});

test("inferzero: a context above the runner ceiling is refused", async () => {
  const message = await refusal({
    patches: inferzero(),
    call: { name: "select", args: ["inferzero", ["qwen4-35b", "262144"]] },
  });
  expect(message).toContain("INFERZERO_MAX_CONTEXT");
});

test("inferzero: a missing GGUF checkpoint is refused", async () => {
  // The engine loads a GGUF file path, so the existence check verifies the file; a switch that starts nothing
  // would only burn a load cycle.
  const result = await helper({
    patches: inferzero({ checkpoint: false }),
    call: { name: "select", args: ["inferzero", ["qwen4-35b"]] },
  });
  expect(result.ok).toBe(false);
  expect(result.errorType).toBe("FileNotFoundError");
});

test("inferzero: a runner tag cannot escape the models folder", async () => {
  const result = await helper({
    patches: inferzero(),
    call: { name: "select", args: ["inferzero", ["../../etc/passwd"]]},
  });
  expect(result.ok).toBe(false);
  expect(result.errorType).toBe("ValueError");
});

test("strata accepts installed and context variant tags", async () => {
  for (const tag of ["coder-iq1_m-ctx32768", "inkling-2-mini-sq-20", "qwen4-ud-q4_k_xl", "qwen4-ud-q4_k_xl-ctx131072", "coder-iq1_m-ctx262144", "qwen4-gsq-iq3_xxs", "qwen4-gsq-iq3_xxs-ctx131072"]) {
    const matched = await helper({ fullmatch: { attr: "TAG", value: tag } });
    expect(matched.value).toBe(true);
  }
  for (const tag of ["coder-iq1_m-ctx12345", "coder-iq1_m-ctx49152", "qwen4-gsq-iq3_s"]) {
    const matched = await helper({ fullmatch: { attr: "TAG", value: tag } });
    expect(matched.value).toBe(false);
  }
});

const LLAMA_UNIT = `[Service]
ExecStart=/usr/bin/docker run --rm --device /dev/dri -p 8001:8000 ghcr.io/ggml-org/llama.cpp:server-intel -m /models/old.gguf --host 0.0.0.0 --port 8000 --n-gpu-layers 999 --ctx-size 32768 --cache-type-k q8_0 --jinja
`;

const replaceUnit = async (unit: string, model: string, context: number, mtp: boolean, projector: string | null, sampling: string, profile = ""): Promise<string> => {
  const result = await helper({ call: { name: "replace_unit", args: [unit, model, context, mtp, projector, sampling, profile] } });
  if (!result.ok) throw new Error(`replace_unit refused unexpectedly: ${result.error}`);
  return result.value as string;
};

test("a profile adds the qwen4 flags once", async () => {
  const updated = await replaceUnit(LLAMA_UNIT, "unsloth__Qwen4.gguf", 65536, false, null, "-", "qwen4");
  expect(updated.split("--load-mode mmap").length - 1).toBe(1);
  expect(updated).toContain("-ot per_layer_token_embd=CPU");
  expect(updated).toContain("--ctx-size 65536");
  expect(updated).not.toContain("--moe-cache-mib");
});

test("a stale profile flag is replaced not duplicated", async () => {
  const staged = await replaceUnit(LLAMA_UNIT, "new.gguf", 32768, true, null, "temperature=1", "qwen4-moe-cache");
  expect(staged).toContain("--moe-cache-mib 4096");
  const updated = await replaceUnit(staged, "new.gguf", 65536, true, null, "temperature=1", "qwen4");
  for (const flag of ["--load-mode", "--lazy-mode", "-ot "]) {
    expect(updated.split(flag).length - 1).toBe(1);
  }
  expect(updated).not.toContain("--moe-cache-mib");
  expect(updated).toContain("--spec-type draft-mtp --spec-draft-n-max 1");
});

test("a preset without a profile clears an earlier profile's flags", async () => {
  // 2026-12-14: --moe-cache-mib survived a switch away from qwen4-moe-cache and Terse Coder then died with
  // "MoE cache requires a MoE model", crash-looping until the readiness wait timed out.
  const staged = await replaceUnit(LLAMA_UNIT, "unsloth__Qwen4.gguf", 65536, false, null, "", "qwen4-moe-cache");
  expect(staged).toContain("--moe-cache-mib 4096");
  const updated = await replaceUnit(staged, "signal-terse.gguf", 131072, false, null, "", "");
  for (const flag of ["--load-mode", "--lazy-mode", "--moe-cache-mib", "-ot ", "--spec-type"]) {
    expect(updated).not.toContain(flag);
  }
});

test("no profile leaves the command without extra flags", async () => {
  const updated = await replaceUnit(LLAMA_UNIT, "old.gguf", 32768, false, null, "-");
  expect(updated).not.toContain("--load-mode");
  expect(updated).toBe(await replaceUnit(LLAMA_UNIT, "old.gguf", 32768, false, null, "-", ""));
});

test("an unknown or repeated profile is refused", async () => {
  const unknown = await helper({ call: { name: "llama_profile", args: [["a.gguf", "32768", "0", "-", "-", "--profile=qwen5"]] } });
  expect(unknown.ok).toBe(false);
  expect(unknown.error ?? "").toContain("qwen4-moe-cache");
  const repeated = await helper({ call: { name: "llama_profile", args: [["--profile=qwen4", "--profile=qwen4"]] } });
  expect(repeated.ok).toBe(false);
});

test("a valid profile keeps the five positional arguments", async () => {
  const result = await helper({ call: { name: "llama_profile", args: [["a.gguf", "65536", "1", "-", "-", "--profile=qwen4"]] }, after: "LLAMA_SWITCH_PROFILE" });
  expect(result.value).toEqual(["a.gguf", "65536", "1", "-", "-"]);
  expect(result.env).toBe("qwen4");
});