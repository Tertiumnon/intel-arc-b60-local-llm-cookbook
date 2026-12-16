#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { contextSizes, preferredContext } from "./model--switch.constants";
import { detectHardware, describeHardware } from "./model--switch.hardware";

type Preset = { service: string; model: string; context: number; mtp: boolean; profile?: string; tts?: boolean; note?: string; tested?: boolean };

type CodingModel = {
  label: string;
  args: string[];
  contexts: number[];
  recommended: number;
  max: number;
  /** Measured remark shown next to the choice; `undefined` when nothing has been measured for it. */
  note?: string;
};

type CodingEngine = {
  label: string;
  models: CodingModel[];
};

const sortedContexts = (contexts: Iterable<number>): number[] => [...new Set(contexts)].sort((a, b) => a - b);
const contextText = (size: number): string => `${size.toLocaleString("en-US")} tokens`;
// Xenithium's installed runner caps XEN_MAX_CONTEXT at 131,072, so it never reaches the top rung.
const xenithiumContexts = sortedContexts([32768, 65536, 131072]);
const maxOf = (contexts: readonly number[]): number => Math.max(...contexts);

export const codingEngines = (presets: Record<string, Preset | string>): CodingEngine[] => {
  // Strata contexts are the ones with an installed config and runner on the B60 (verified read-only on
  // 2026-12-14: /models/Strata/strata-*.json and run-*.sh). A ladder size without both files makes the helper fail,
  // so the menus below only offer what exists; regenerate them after any `strata` update that adds a variant.
  const strata: CodingModel[] = [
    {
      label: "ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-Coder-GGUF (IQ1_M)",
      args: ["--service=strata", "--model=coder:IQ1_M"],
      contexts: [32768, 65536, 131072],
      recommended: 131072,
      max: 131072,
    },
    {
      label: "ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF (IQ2_XS)",
      args: ["--service=strata", "--model=qwen:IQ2_XS"],
      contexts: [65536, 131072],
      recommended: 131072,
      max: 131072,
    },
    {
      // 131,072 and 262,144 do not fit: the engine loads 14.62 GiB of experts and the 131K KV cache pushes the
      // allocation past the 22.7 GiB B60, so the engine exits before it is ready (Dec 6, 11:03). The installed
      // variants are 57,344 (the base config, no longer a ladder size) and 65,536.
      label: "strata-engine/Inkling-2-Mini-Strata (SQ-20)",
      args: ["--service=strata", "--model=inkling-2-mini:SQ-20"],
      contexts: [65536],
      recommended: 65536,
      max: 65536,
    },
    {
      label: "unsloth/Qwen4-35B-A3B-GGUF (UD-Q4_K_XL)",
      args: ["--service=strata", "--model=qwen4:UD-Q4_K_XL"],
      contexts: [65536, 131072],
      recommended: preferredContext,
      max: 131072,
      // Measured 2026-12-14 at 131,072; a different quant than the llama.cpp Qwen4 rows, so it is not an engine-only
      // comparison. See content/results.md#qwen4-vs-terse-coder-at-131k-december-14-2026.
      note: "54.8 tok/s at 128K; UD-Q4_K_XL here against UD-IQ4_XS on llama.cpp",
    },
  ];
  // The arc-lab DFlash2 engine was removed on 2026-12-14 with the Qwen3.8 UD-Q4_K_M weights and its drafter; see
  // content/code_generation/INSTALL.md for what a reinstall would take.
  // No model has been measured on this B60 yet, so the engine stays last in the menu and its runner has to be
  // installed by hand first (content/setup.md). The switch refuses a context that runner does not serve.
  const xenithium: CodingModel[] = [
    {
      label: "dbirks/Qwen3.8-27B-W4A16-AutoRound (18.1 GiB)",
      // The runner's own default of 49,152 is no longer a supported ladder size, so the switch always passes
      // --context explicitly; it refuses sizes above XEN_MAX_CONTEXT (131,072 here). Nothing on this engine has been
      // measured at any size since the cleanup, so the pick follows the large-task default and is untested.
      args: ["--service=xenithium", "--model=qwen38-27b-w4a16", `--context=${preferredContext}`],
      contexts: xenithiumContexts,
      recommended: preferredContext,
      max: maxOf(xenithiumContexts),
    },
  ];
  // First run 2026-12-15 at 65,536: 88.4 tok/s with reasoning on, a different engine, quant and reasoning setting
  // from the llama.cpp Qwen4 rows. The 131,072 rung is still unmeasured, and XES_MAX_CONTEXT is a plan, not a fit.
  const xeServe: CodingModel[] = [
    {
      label: "turboderp/Qwen4-35B-A3B-exl3 (3.65 bpw, 15.33 GiB)",
      args: ["--service=xe-serve", "--model=qwen4-35b-exl3-3.65", `--context=${preferredContext}`],
      contexts: [32768, 65536, 131072],
      recommended: preferredContext,
      max: 131072,
      note: "89.1 tok/s and 6/10 basic tasks at 131,072 - EXL3 weights, so not comparable with the llama.cpp Qwen4 rows",
    },
  ];
  // urakozz/intel-arc-inference-server. Its hardware check names the B60 (0xe211) `Unsupported` and refuses it unless
  // the runner sets ALLOW_B60_EXPERIMENT=1, in which case it runs the B65 kernels and prints that the run is
  // experimental. Its own figures are 32.5 GB-card figures; this card has 22.71 GiB.
  // Measured 2026-12-15 at 131,072: the top rung loads beside 19.5 GB of weights and decode is 114.06 tok/s on
  // average with reasoning on. The 32,768 and 65,536 rungs have no number, so they stay untested.
  // The 256,144 rung needs two server-side changes the helper checks before switching: ARCIS_MAX_CONTEXT raised in
  // the runner, and --kv-cache int8 in its docker line. Upstream serves 262k on one 32 GB card without the int8 KV
  // and 524k with it; this card has 22.71 GiB, so the planner measures what is left at startup and refuses what does
  // not fit. Untested here — see content/code_generation/INSTALL.md#256144-context-on-arcis-untested.
  const arcis: CodingModel[] = [
    {
      label: "urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound (19.5 GB)",
      args: ["--service=arcis", "--model=qwen4-35b-w4a16", `--context=${preferredContext}`],
      contexts: [32768, 65536, 131072, 262144],
      recommended: preferredContext,
      max: 262144,
      note: "experimental B60 support; 114.1 tok/s at 131,072 with reasoning on, no quality pass yet, and nothing measured at 32,768 or 65,536",
    },
  ];
  // llama.cpp models come from the presets: one entry per model + MTP setting, offering only the
  // contexts that exist as presets. A preset may name a helper `profile` (the Qwen4 flags); it is passed through
  // so the switch can rebuild the unit with them.
  const llama: CodingModel[] = [];
  const seen = new Set<string>();
  for (const [name, preset] of Object.entries(presets)) {
    if (typeof preset === "string" || preset.service !== "llama" || preset.tts || name.includes(":ctx")) continue;
    const key = `${preset.model}/${preset.mtp}/${preset.profile ?? ""}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const contexts = sortedContexts(
      Object.entries(presets).flatMap(([variant, value]) =>
        typeof value !== "string" && (variant === name || variant.startsWith(`${name}:ctx`)) ? [value.context] : []),
    );
    const base = `${preset.model} (MTP ${preset.mtp ? "on" : "off"}${preset.profile ? `, profile ${preset.profile}` : ""})`;
    llama.push({
      // The menu is where MTP and the expert-cache variants get chosen, so the presets carry their measured remark
      // (`note` in presets.json) rather than leaving three near-identical Qwen4 entries unexplained.
      label: preset.note ? `${base} - ${preset.note}` : base,
      args: [`--preset=${name}`],
      contexts,
      recommended: Math.min(maxOf(contexts), preferredContext),
      max: maxOf(contexts),
      note: preset.note,
    });
  }
  return [
    { label: "llama.cpp", models: llama },
    { label: "Strata", models: strata },
    { label: "Xenithium (SYCL, experimental)", models: xenithium },
    { label: "xe-serve (Level Zero, experimental)", models: xeServe },
    { label: "Intel Arc inference server (Level Zero, experimental B60)", models: arcis },
  ];
};

export const codingModels = (presets: Record<string, Preset | string>): CodingModel[] =>
  codingEngines(presets).flatMap((engine) => engine.models);

/** Does this model's argument list already say which context to serve? llama.cpp presets do (`--preset=` names a rung),
 * Strata does not - it picks an installed config file from `--context`, and without one it takes the base config whose
 * `--max-context` may be smaller than the recommended rung. Dropping the flag for the recommended size on 2026-12-14
 * therefore served Qwen4 at 65,536 while the menu said 131,072. */
const encodesContext = (args: readonly string[]): boolean => args.some((arg) => arg.startsWith("--preset=") || arg.startsWith("--context="));

export const codingArgs = (model: CodingModel, context: number): string[] => {
  if (!model.contexts.includes(context)) throw new Error("Choose a listed context size");
  const withContext = (arg: string): string[] => [...model.args.filter((item) => item !== arg && !item.startsWith("--context=")), arg];
  if (!encodesContext(model.args)) return withContext(`--context=${context}`);
  if (context === model.recommended) return model.args;
  const suffix: Record<number, string> = { 32768: "32k", 65536: "64k", 131072: "128k", 262144: "256k" };
  if (model.args[0].startsWith("--preset=")) return [`${model.args[0]}:ctx${suffix[context]}`];
  return withContext(`--context=${context}`);
};

const contextLabels = (model: CodingModel, hardware: string): string[] =>
  model.contexts.map((size) => {
    const marks = [size === model.recommended ? "recommended" : null, size === model.max ? `max for ${hardware}` : null]
      .filter((mark): mark is string => mark !== null)
      .join(", ");
    return `${contextText(size)}${marks ? ` (${marks})` : ""}`;
  });

const main = async (): Promise<void> => {
  if (process.argv.length !== 2) throw new Error("Run bun run switch:coding without arguments");
  const sshHost = Bun.env.AI_SSH_HOST?.trim();
  if (!sshHost) throw new Error("Set AI_SSH_HOST in the root .env");
  const detected = await detectHardware(sshHost);
  const hardware = describeHardware(detected);
  const presets = await Bun.file(new URL("./presets.json", import.meta.url)).json() as Record<string, Preset | string>;
  const engines = codingEngines(presets);
  const input = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const lines = input[Symbol.asyncIterator]();
  const select = async (title: string, labels: string[]): Promise<number> => {
    process.stdout.write(`${title}\n${labels.map((label, index) => `  ${index + 1}. ${label}`).join("\n")}\nChoose a number: `);
    const answer = await lines.next();
    if (answer.done || !/^\d+$/.test(answer.value.trim())) throw new Error("Enter a number from the list");
    const index = Number(answer.value.trim()) - 1;
    if (index < 0 || index >= labels.length) throw new Error("Choose a number from the list");
    return index;
  };
  try {
    const engine = engines[await select("Choose an engine:", engines.map((item) => `${item.label} (${item.models.length} model${item.models.length === 1 ? "" : "s"})`))];
    const model = engine.models[await select(`Choose a model for ${engine.label}:`, engine.models.map((item) => item.label))];
    const context = model.contexts[
      await select(`Choose a context size (recommended and max are for: ${hardware}):`, contextLabels(model, hardware))
    ];
    input.close();
    const chosen = codingArgs(model, context);
    process.stdout.write(`Switching to ${model.label} at ${contextText(context)} (${chosen.join(" ")}).\n`);
    if (model.note) process.stdout.write(`Measured: ${model.note}.\n`);
    // Only the llama branch names a preset whose rung was measured; Strata and Xenithium have no per-setting record.
    const presetName = chosen.find((arg) => arg.startsWith("--preset="))?.slice("--preset=".length);
    if (presetName) {
      const setting = presets[presetName] as Preset | string | undefined;
      if (typeof setting !== "object" || !setting.tested) {
        process.stdout.write(`${presetName} has not been run on this B60 at ${contextText(context)}; content/results.md may have no row for it.\n`);
      }
    }
    const child = spawn(process.execPath, ["scripts/model--switch/model--switch.ts", ...codingArgs(model, context)], { stdio: "inherit" });
    const code = await new Promise<number>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (status) => resolve(status === null ? 1 : status));
    });
    if (code !== 0) throw new Error(`Model switch failed with exit code ${code}`);
  } finally {
    input.close();
  }
};

if (import.meta.main) {
  await main().catch((error: Error) => {
    process.stderr.write(`Model selection failed: ${error.message}\n`);
    process.exitCode = 1;
  });
}
