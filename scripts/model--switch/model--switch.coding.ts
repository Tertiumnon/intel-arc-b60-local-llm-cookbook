#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { contextSizes } from "./model--switch.constants";
import { detectHardware, describeHardware } from "./model--switch.hardware";

type Preset = { service: string; model: string; context: number; mtp: boolean; tts?: boolean };

type CodingModel = {
  label: string;
  args: string[];
  contexts: number[];
  recommended: number;
  max: number;
};

type CodingEngine = {
  label: string;
  models: CodingModel[];
};

const sortedContexts = (contexts: Iterable<number>): number[] => [...new Set(contexts)].sort((a, b) => a - b);
const contextText = (size: number): string => `${size.toLocaleString("en-US")} tokens`;
const fullLadder = sortedContexts(contextSizes);
const maxOf = (contexts: readonly number[]): number => Math.max(...contexts);

export const codingEngines = (presets: Record<string, Preset | string>): CodingEngine[] => {
  const strata: CodingModel[] = [
    {
      label: "ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-Coder-GGUF (IQ1_M)",
      args: ["--service=strata", "--model=coder:IQ1_M"],
      contexts: fullLadder,
      recommended: 131072,
      max: maxOf(fullLadder),
    },
    {
      label: "ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-GGUF (IQ2_XS)",
      args: ["--service=strata", "--model=qwen:IQ2_XS"],
      contexts: fullLadder,
      recommended: 131072,
      max: maxOf(fullLadder),
    },
    {
      // 131,072 and 262,144 do not fit: the engine loads 14.62 GiB of experts and the 131K KV cache pushes the
      // allocation past the 22.7 GiB B60, so the engine exits before it is ready (Dec 6, 11:03). 57,344 was the
      // last tested size; on the new ladder only 32,768 stays below it, and 65,536 is offered untested.
      label: "strata-engine/Inkling-2-Mini-Strata (SQ-20)",
      args: ["--service=strata", "--model=inkling-2-mini:SQ-20"],
      contexts: [32768, 65536],
      recommended: 32768,
      max: 65536,
    },
    {
      label: "unsloth/Qwen4-35B-A3B-GGUF (UD-Q4_K_XL)",
      args: ["--service=strata", "--model=qwen4:UD-Q4_K_XL"],
      contexts: fullLadder,
      recommended: 65536,
      max: maxOf(fullLadder),
    },
  ];
  const arcLab: CodingModel = {
    label: "unsloth/Qwen3.8-27B-GGUF/Qwen3.8-27B-UD-Q4_K_M.gguf (DFlash2, experimental)",
    args: ["--service=arc-lab"],
    contexts: fullLadder,
    recommended: 65536,
    max: maxOf(fullLadder),
  };
  // No model has been measured on this B60 yet, so the engine stays last in the menu and its runner has to be
  // installed by hand first (content/setup.md). The switch refuses a context that runner does not serve.
  const xenithium: CodingModel[] = [
    {
      label: "dbirks/Qwen3.8-27B-W4A16-AutoRound (18.1 GiB)",
      // The runner's own default of 49,152 is no longer a supported ladder size, so the switch always passes
      // --context explicitly; it refuses sizes above XEN_MAX_CONTEXT. Nothing has been re-measured since.
      args: ["--service=xenithium", "--model=qwen38-27b-w4a16", "--context=32768"],
      contexts: fullLadder,
      recommended: 32768,
      max: maxOf(fullLadder),
    },
  ];
  // llama.cpp models come from the presets: one entry per model + MTP setting, offering only the
  // contexts that exist as presets, which is now every ladder size for each model.
  const llama: CodingModel[] = [];
  const seen = new Set<string>();
  for (const [name, preset] of Object.entries(presets)) {
    if (typeof preset === "string" || preset.service !== "llama" || preset.tts || name.includes(":ctx")) continue;
    const key = `${preset.model}/${preset.mtp}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const contexts = sortedContexts(
      Object.entries(presets).flatMap(([variant, value]) =>
        typeof value !== "string" && (variant === name || variant.startsWith(`${name}:ctx`)) ? [value.context] : []),
    );
    llama.push({
      label: `${preset.model} (MTP ${preset.mtp ? "on" : "off"})`,
      args: [`--preset=${name}`],
      contexts,
      recommended: preset.context,
      max: maxOf(contexts),
    });
  }
  return [
    { label: "llama.cpp", models: llama },
    { label: "Strata", models: strata },
    { label: "arc-lab (DFlash2, Vulkan)", models: [arcLab] },
    { label: "Xenithium (SYCL, experimental)", models: xenithium },
  ];
};

export const codingModels = (presets: Record<string, Preset | string>): CodingModel[] =>
  codingEngines(presets).flatMap((engine) => engine.models);

export const codingArgs = (model: CodingModel, context: number): string[] => {
  if (!model.contexts.includes(context)) throw new Error("Choose a listed context size");
  if (context === model.recommended) return model.args;
  const suffix: Record<number, string> = { 32768: "32k", 65536: "64k", 131072: "128k", 262144: "256k" };
  if (model.args[0].startsWith("--preset=")) return [`${model.args[0]}:ctx${suffix[context]}`];
  return [...model.args.filter((arg) => !arg.startsWith("--context=")), `--context=${context}`];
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
