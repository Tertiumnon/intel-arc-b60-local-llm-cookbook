#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { loadYaml } from "../yaml/yaml";
import { preferredContext, type Service } from "./model--switch.constants";
import { detectHardware, describeHardware } from "./model--switch.hardware";
import { strataModels } from "./model--switch.registry";
import { cli } from "../cli--run/cli--run";
import { sshHost } from "../ssh--run/ssh--run";

type Preset = { service: Service; model: string; context: number; mtp: boolean; profile?: string; tts?: boolean; note?: string; tested?: boolean };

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
// Xenithium's installed runner is the one-card Qwen4 preset (262,144), so the menu offers the whole ladder.
const xenithiumContexts = sortedContexts([32768, 65536, 131072, 262144]);
const maxOf = (contexts: readonly number[]): number => Math.max(...contexts);

export const codingEngines = (presets: Record<string, Preset | string>): CodingEngine[] => {
  // Strata models come from the registry: one entry per model, offering only the contexts that have an installed
  // config and runner on the B60 (a ladder size without both files makes the helper fail). The registry is the single
  // source of truth the switch reads too; its comments carry the fit/measured history, and
  // The adding-new-engines-or-models skill walks through adding an entry.
  const strata: CodingModel[] = strataModels.map((model) => ({
    label: model.label,
    args: ["--service=strata", `--model=${model.spec}`],
    contexts: model.contexts,
    recommended: Math.min(maxOf(model.contexts), preferredContext),
    max: maxOf(model.contexts),
    note: model.note,
  }));
  // The arc-lab DFlash2 engine was removed on 2026-12-14 with the Qwen3.8 UD-Q4_K_M weights and its drafter; see
  // content/code_generation/INSTALL.md for what a reinstall would take.
  // The engine is experimental, so it stays last in the menu; its runner is installed by hand (content/setup.md).
  // Its 131,072 rung was measured once on 2026-12-22, so only that rung is marked. The switch refuses a context
  // that runner does not serve.
  //
  // Muse Glimmer 1.5 30B rides the Xenithium port (Niluthon/Xenithium#96, branch muse-glimmer-1.5-30b, checked
  // out by update:engine:xenithium -- --ref=96): the muni501 GPTQ int4 g128 bake (20.8 GiB) with the meta-models
  // DFlash2 assistant, served with the documented recipe of the checkout's docs/muse-glimmer.md on one card
  // (XEN_TP 1, 8 slots, auto KV pool, prefix cache, 4096-token prefill chunks, int4 drafter) and vision off:
  // the recipe's 4.45 GiB tower reservation leaves room for only 10,432 tokens of context on this card - below
  // the lowest rung - which is how the first switch on 2026-12-22 failed; with vision off the 131,072 KV
  // (1.79 GiB) fits the 5.47 GiB the load leaves free, so every rung here fits on paper. Nothing is measured on
  // this B60 yet: the port was validated on 2x B70 (TP2) and a single B70. The runner caps at 131,072; the
  // trained length is 1,048,576 but no rung above this has been started here.
  const xenithium: CodingModel[] = [
    {
      label: "Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound (15.5 GiB int4 experts on one card)",
      // The runner defaults to 131,072 and the switch always passes --context explicitly; it refuses sizes above
      // XEN_MAX_CONTEXT (262,144, the upstream one-card preset's context). Vision is on in the runner
      // (XEN_VISION=1, matching the shipped .tp1 preset's default; the 2026-12-29 vision-on default). Measured 2026-12-22 at 131,072:
      // mean decode with a 264-1,464 per-run spread, 9/9 of the current quality suite. The other rungs stay untested.
      args: ["--service=xenithium", "--model=qwen4-35b-a3b-w4a16", `--context=${preferredContext}`],
      contexts: xenithiumContexts,
      recommended: preferredContext,
      max: maxOf(xenithiumContexts),
      note: "690.6 tok/s mean decode and 9/9 quality tasks at 131,072 on 2026-12-22 (decode spread 264-1,464); 262,144 unstarted",
    },
    {
      label: "muni501/Muse-Glimmer-1.5-30B-GPTQ-Int4-G128 + DFlash2 assistant (unmeasured on this card)",
      args: ["--service=xenithium", "--model=muse-glimmer-30b-gptq-int4", `--context=${preferredContext}`],
      contexts: [32768, 65536, 131072],
      recommended: preferredContext,
      max: 131072,
    },
  ];
  // B-Line v1.4.0-rc1 (a fork of Xenithium): Muse-Glimmer 1.5 30B W4-g32 with the QAT-g256 head, DBlaze-P8
  // drafter and int4 KV on one card (TP1). Upstream's numbers are 1x B70: 170.3 tok/s at temp 1.0 with the wide
  // draft tree; 249.1 / 317.9 on 2x / 4x B70, 8 users at 1M context and the 1,781 tok/s code-editing figure are
  // multi-card and do not apply to this single B60. Vision is off on this card until a B60 load proves the fit.
  const bLine: CodingModel[] = [
    {
      label: "nxtlvltech/Muse-Glimmer-1.5-30B-B-Line W4-g32 + QAT-g256 + DBlaze-P8 (unmeasured on this B60)",
      args: ["--service=b-line", "--model=muse-glimmer-w4-g32", `--context=${preferredContext}`],
      contexts: [32768, 65536, 131072],
      recommended: preferredContext,
      max: 131072,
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
    // meta-models Muse Glimmer 1.5 30B from the official INT4 QAT checkpoint (13.38 GiB LLM + 1.57 GiB 50L vision,
    // Apache-2.0), served by xe-serve's native muse_glimmer engine. That engine landed in v0.17.0 and the tree here
    // (v0.15.0-rc.4) has no Muse support at all, so nothing below has been run: update the engine first (see
    // content/code_generation/INSTALL.md#muse-glimmer-15-30b-on-xe-serve).
    // The top rung is 131,072, not 262,144, because Muse's int4 KV - what lifts 256K into 22.71 GiB - also arrives
    // with 0.17.0, and the runner sets XES_MAX_CONTEXT to the same rung the menu offers. `xe-serve inspect` on the
    // installed engine estimates 22.42 GiB of BF16 KV at 128K, so even this rung is a plan and not a measured fit.
    {
      label: "meta-models/Muse-Glimmer-1.5-30B-INT4 (13.38 GiB + 1.57 GiB vision)",
      args: ["--service=xe-serve", "--model=muse-glimmer-30b-int4", `--context=${preferredContext}`],
      contexts: [32768, 65536, 131072],
      recommended: preferredContext,
      max: 131072,
    },
  ];
  // urakozz/intel-arc-inference-server, moved to 1.14.0-bmg-g21 on 2026-12-25 (`bun run update:engine:arcis`):
  // the engine's hardware check names the B60 (0xe211) CardSupport::Full there, the old ALLOW_B60_EXPERIMENT gate
  // is gone from the tree, and -bmg-g21 is the build upstream publishes for this card. Its own figures are 32.5 GB-
  // card figures; this card has 22.71 GiB.
  // The Qwen4 row was measured 2026-12-15 at 131,072 under the 1.9.1 experimental gate (B65 kernels): decode
  // averaged 114.06 tok/s with reasoning on. The 32,768 and 65,536 rungs have no number, so they stay untested.
  // The 256,144 rung needs two server-side changes the helper checks before switching: ARCIS_MAX_CONTEXT raised in
  // the runner, and --kv-cache int8 in its docker line. Upstream serves 262k on one 32 GB card without the int8 KV
  // and 524k with it; this card has 22.71 GiB, so the planner measures what is left at startup and refuses what does
  // not fit. Loaded once on 2026-12-16 (old-suite quality runs at 262,144, no speed measure) — see
  // content/code_generation/INSTALL.md#256144-context-on-arcis-loaded-once-no-speed-measure.
  //
  // The Muse Glimmer row is the official INT4 QAT checkpoint (meta-models/Muse-Glimmer-1.5-30B-INT4, Apache-2.0)
  // that v1.14.0 added first-class support for. Vision is on - the runner passes --vision on (the 2026-12-29
  // default for every model); the tower's 1.57 GiB VRAM comes out of the context, which is how the Xenithium
  // Muse row lost its rungs - and the engine refuses
  // --kv-cache by name (the checkpoint's QAT recipe carries the 4-bit interleaved KV itself). The runner caps at
  // 131,072; nothing is measured on this card yet.
  // The row is preset-based (muse-glimmer-arcis, like the llama rows): the checkpoint's recommended sampling
  // (generation_config.json: temperature 1.0, top_p 0.95, top_k 64) and the 8,192-token thinking budget travel
  // with every switch, so a menu or --preset run applies them instead of leaving sampling to the engine's
  // defaults and thinking at the engine's xhigh.
  const arcis: CodingModel[] = [
    {
      label: "urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound (19.5 GB)",
      args: ["--service=arcis", "--model=qwen4-35b-w4a16", `--context=${preferredContext}`],
      contexts: [32768, 65536, 131072, 262144],
      recommended: preferredContext,
      max: 262144,
      note: "114.1 tok/s and 9/9 current-suite tasks at 131,072 with reasoning on (measured 2026-12-15 on the 1.9.1 experimental B60 gate, B65 kernels); thinking loops need a per-request thinking budget, see code_generation/INSTALL.md",
    },
    {
      label: "meta-models/Muse-Glimmer-1.5-30B-INT4 (13.38 GiB + 1.57 GiB vision tower, unmeasured on this card)",
      args: ["--preset=muse-glimmer-arcis"],
      contexts: [32768, 65536, 131072],
      recommended: preferredContext,
      max: 131072,
    },
  ];
  // inferzero: a Level Zero runtime that serves GGUF checkpoints (Qwen4-35B-A3B UD-IQ4_XS here, the same split
  // GGUFs llama.cpp serves) with built-in MTP speculative decoding; the runner turns its web UI off and the engine
  // serves the OpenAI-compatible API on 8080. Nothing is measured on this B60 yet and the runner caps at 131,072
  // (INFERZERO_MAX_CONTEXT), so no rung above that is offered.
  const inferzero: CodingModel[] = [
    {
      label: "unsloth/Qwen4-35B-A3B Q4_XS (unmeasured on this card)",
      args: ["--service=inferzero", "--model=qwen4-35b", `--context=${preferredContext}`],
      contexts: [32768, 65536, 131072],
      recommended: preferredContext,
      max: 131072,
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
      // (`note` in model--switch.preset.yml) rather than leaving three near-identical Qwen4 entries unexplained.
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
    { label: "Intel Arc inference server (Level Zero)", models: arcis },
    { label: "inferzero (Level Zero, experimental)", models: inferzero },
    { label: "B-Line (Xenithium fork, v1.4.0-rc1)", models: bLine },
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

/** The reasoning effort of the post-switch smoke request. Two Muse cases refuse or drop "none": Xenithium's Muse
 * rides the Xenithium port's Jinja chat template, which defaults an absent value to xhigh - a "Reasoning strength:
 * 512" line in the system prompt - so the "none" smoke request, which the server turns into a thinking-off
 * request with the effort dropped, still tells the model to think hard; the parser drops the to=self blocks and
 * the 128-token budget runs out before the answer arrives: HTTP 200 with empty content (2026-12-22, the first
 * Muse switch that loaded). arcis's b70-serve is harsher: its Muse renderer refuses every reasoning_effort
 * outside low/medium/high/xhigh with HTTP 400 (src/server/chat_muse.cc, muse_controls), and arcis serves under
 * the mixed-case repo id, so the match is case-insensitive. "low" is the minimal setting both accept; every other
 * engine and model keeps "none" (qwen4 maps it to off, the rest ignore it). Scoped per engine: xe-serve's Muse
 * checks passed with "none". b-line is a Xenithium fork whose Muse template opens a think block the engine only
 * closes on `</think>`: with an effort field the whole reply lands in `reasoning` and `content` stays empty
 * (observed 2026-12-26), and a top-level effort re-enables thinking (source server.cpp), so b-line's smoke asks
 * for thinking off through the template kwarg and omits the effort entirely. */
export const smokeFields = (service: string, modelId: string): Record<string, unknown> => {
  if (service === "b-line") return { chat_template_kwargs: { enable_thinking: false } };
  if ((service === "xenithium" || service === "arcis") && /muse/i.test(modelId)) return { reasoning_effort: "low" };
  return { reasoning_effort: "none" };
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
  const host = sshHost();
  const detected = await detectHardware(host);
  const hardware = describeHardware(detected);
  const presets = await loadYaml<Record<string, Preset | string>>(new URL("../../profiles/model--switch.preset.yml", import.meta.url));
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
    // The llama and Muse-arcis rows name a preset; an untested one gets this warning. The other engines have no
    // per-setting record.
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

if (import.meta.main) await cli(main);
