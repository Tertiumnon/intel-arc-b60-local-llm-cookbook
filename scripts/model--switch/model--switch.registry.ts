// The one typed source of truth for what `switch --service=strata --model=<spec>` routes to, which server files it
// maps to, and the hardware/engine limits it carries.
//
// Before this file the Strata model knowledge was scattered across four places that had to agree by hand: the
// family:quant regex and three ad-hoc cross-checks in model--switch.ts, the `strataMaxContext` table, the
// `installedTag` special-case, the hand-written Strata menu entries in model--switch.coding.ts, and the helper's
// `TAG` regex on the server. A quant wired in one place but not another failed only at switch time - or worse,
// loaded a pack the engine could not run (the 2026-12-17 GSQ-RCO incident; see the adding-new-engines-or-models skill).
// Now the switch and the menu both derive from this table, and model--switch.registry.test.ts asserts every tag
// here still fullmatches the helper's `TAG` and that the menu mirrors the table.
//
// The other engines (xenithium, xe-serve, arcis) serve a free-form RUNNER_TAG the helper validates on the server,
// so they carry no table; only Strata maps a family:quant spec to a tag, config and runner. Add an engine here only
// if it grows a family:quant style mapping of its own.

/** The Strata engine component a model needs, and the oldest version that can load it. */
export type EngineRequirement = {
  /** The run config's `exe` component id, e.g. `strata-q4-lite`. */
  component: string;
  // The oldest engine version carrying the kernels/codecs this pack uses. An older engine refuses to load the pack
  // with `strata generate: layer N's experts are ... which this engine has no GPU kernels for` and the switch then
  // fails with "strata.service stopped during startup". Check the installed version with
  // `cd /models/Strata/terminal && .venv/bin/python strata.py update --check`.
  minVersion: string;
  /** Why the floor exists, so a future reader does not have to re-derive it from the engine source. */
  why: string;
};

export type StrataModel = {
  /** The `family:quant` spec `--model=` and the menu use, e.g. `coder:IQ1_M`. */
  spec: string;
  /** The tag the server carries: `run-<tag>.sh`, `strata-<tag>.json`, and the helper argument. */
  tag: string;
  /** The menu label. */
  label: string;
  /** Context rungs the menu offers - the ones with an installed config and runner on the B60. */
  contexts: number[];
  // Hardware ceiling: a context above this crashes the engine (the KV cache does not fit beside the experts), not
  // merely a missing file, so the switch refuses it before SSH. Omitted when every ladder rung fits.
  maxContext?: number;
  /** Measured remark shown beside the choice; `undefined` when nothing has been measured for it. */
  note?: string;
  /** Set when the model needs a Strata engine newer than a fresh install ships. */
  requires?: EngineRequirement;
};

export const strataModels: readonly StrataModel[] = [
  {
    spec: "coder:IQ1_M",
    tag: "coder-iq1_m",
    label: "ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-Coder-GGUF (IQ1_M)",
    contexts: [32768, 65536, 131072],
  },
  {
    spec: "qwen:IQ2_XS",
    tag: "iq2_xs",
    label: "ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF (IQ2_XS)",
    contexts: [65536, 131072],
  },
  {
    // 131,072 and 262,144 do not fit: the engine loads 14.62 GiB of experts and the 131K KV cache pushes the
    // allocation past the 22.7 GiB B60, so the engine exits before it is ready (Dec 6, 11:03). The installed
    // variants are 57,344 (the base config, no longer a ladder size) and 65,536.
    spec: "inkling-2-mini:SQ-20",
    tag: "inkling-2-mini-sq-20",
    label: "strata-engine/Inkling-2-Mini-Strata (SQ-20)",
    contexts: [65536],
    maxContext: 65536,
  },
  {
    // Measured 2026-12-14 at 131,072; a different quant than the llama.cpp Qwen4 rows, so it is not an engine-only
    // comparison. See content/results.md#qwen4-vs-terse-coder-at-131k-december-14-2026.
    spec: "qwen4:UD-Q4_K_XL",
    tag: "qwen4-ud-q4_k_xl",
    label: "unsloth/Qwen4-35B-A3B-GGUF (UD-Q4_K_XL)",
    contexts: [65536, 131072],
    note: "54.8 tok/s at 128K; UD-Q4_K_XL here against UD-IQ4_XS on llama.cpp",
  },
  {
    // Installed 2026-12-17 from the alesha-pro/Strata fork's HF pack; the engine is the installed upstream SYCL build
    // (the fork changes only its CUDA path). Uncensored by default through the pack's control vector. Nothing has been
    // measured on this card yet, so every rung stays untested. The pack's GSQ-RCO experts need engine 0.1.83+, so the
    // floor below is the load-bearing fact: see .agents/skills/adding-new-engines-or-models/SKILL.md#the-engine-capability-gate.
    spec: "qwen4-gsq:IQ3_XXS",
    tag: "qwen4-gsq-iq3_xxs",
    label: "alesha-pro/Qwen4-35B-A3B-GSQ-RCO-Uncensored-GGUF (IQ3_XXS)",
    contexts: [32768, 65536, 131072],
    note: "uncensored by default (control vector); installed 2026-12-17, not measured on this card yet",
    requires: {
      component: "strata-q4-lite",
      minVersion: "0.1.83",
      why: "the pack's IQ2_XXS/IQ3_S experts need the GSQ-RCO/UD expert codecs added in 708f480a1 (v0.2.30); an older engine refuses them with \"no GPU kernels for ... experts\"",
    },
  },
];

const bySpec = new Map(strataModels.map((model) => [model.spec, model]));

/** The spec the switch falls back to when `--service=strata` is given with no `--model=`. */
export const defaultStrataSpec = "coder:IQ1_M";

/** Resolve a `family:quant` spec to its registry entry; an unknown spec fails here with the known ones listed. */
export const strataModelFor = (spec: string): StrataModel => {
  const found = bySpec.get(spec);
  if (!found) {
    throw new Error(
      `unknown Strata model "${spec}"; the registry knows ${strataModels.map((model) => model.spec).join(", ")}. ` +
        `To add one, add an entry to scripts/model--switch/model--switch.registry.ts and install the matching ` +
        `run-<tag>.sh and strata-<tag>.json on the server; see the adding-new-engines-or-models skill.`,
    );
  }
  return found;
};