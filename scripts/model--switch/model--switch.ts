#!/usr/bin/env bun
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { cli } from "../cli--run/cli--run";
import { requireSuccess, runRemote, sshHost } from "../ssh--run/ssh--run";
import { loadYaml } from "../yaml/yaml";
import { required } from "../env--read/env--read";
import { contextSizes, preferredContext, services, type Service } from "./model--switch.constants";
import { smokeFields } from "./model--switch.coding";
import { compareEngineVersions, defaultStrataSpec, strataModelFor } from "./model--switch.registry";
import { paramsText, validateParams, type RequestParams } from "./model--switch.params";
import { displayName, splitQuant, type DisplayParts } from "./model--switch.display";
import { profileFileFor, recordSwitch } from "./model--switch.profile";

const root = path.resolve(import.meta.dir, "../..");
const envFile = path.join(root, ".env");
const safeRepo = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._-]*$/;
const safeFile = /^[A-Za-z0-9][A-Za-z0-9._-]*\.gguf$/i;
const HELPER = "/usr/local/sbin/llama-model-switch";

const modelSpec = (repoName: string, fileName: string): { repo: string; file: string; local: string } => {
  const repo = required(repoName);
  const file = required(fileName);
  if (!safeRepo.test(repo) || !safeFile.test(file)) {
    throw new Error(`${repoName} must be owner/repo and ${fileName} must be a GGUF basename`);
  }
  return { repo, file, local: `${repo.split("/")[0]}__${file}` };
};

const downloadScript = `set -euo pipefail
repo="$1"; file="$2"; owner="$3"
target="/models/gguf/\${owner}__\${file}"
if [ -s "$target" ]; then echo "Reusing $target"; exit 0; fi
if [ -e "$target" ]; then echo "Empty target: $target" >&2; exit 1; fi
source="$("$HOME/.local/bin/hf" download "$repo" "$file" --cache-dir /models/.hf-cache/hub --quiet)"
source="$(readlink -f "$source")"
test -s "$source"
ln "$source" "$target"
echo "Downloaded $target"
`;

const vscodePath = (): string => {
  if (Bun.env.VSCODE_MODELS_FILE) return Bun.env.VSCODE_MODELS_FILE;
  if (process.platform === "win32") return path.join(required("APPDATA"), "Code", "User", "chatLanguageModels.json");
  if (process.platform === "darwin") return path.join(homedir(), "Library", "Application Support", "Code", "User", "chatLanguageModels.json");
  return path.join(homedir(), ".config", "Code", "User", "chatLanguageModels.json");
};

type VsModel = Record<string, unknown> & { id?: string; url?: string };
type VsProvider = Record<string, unknown> & { models: VsModel[] };

const updateVsCode = async ({ modelId, context, vision, service, url, samplingParams, display }: { modelId: string; context: number; vision: boolean; service: Service; url: string; samplingParams: RequestParams | undefined; display: DisplayParts }): Promise<void> => {
  const file = vscodePath();
  let providers: VsProvider[];
  let original = "";
  try {
    original = await readFile(file, "utf8");
    providers = JSON.parse(original) as VsProvider[];
    if (!Array.isArray(providers)) throw new Error("expected a JSON array");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    providers = [];
  }

  url = `${url}/chat/completions`;
  // One provider per service, found by name. Matching by URL is ambiguous because every service shares port 8080.
  // The provider is `arc-b60--{engine}` and the model carries the full {server}--{engine}--{author}--{model}--{quant} display name;
  // the `id` stays the server's own id, which a request must match exactly.
  const providerName = `arc-b60--${service}`;
  const legacyName = service === "strata" ? "Strata (Arc B60)" : undefined;
  let provider = providers.find((entry) => entry.name === providerName) ?? providers.find((entry) => entry.name === legacyName);
  if (!provider) {
    provider = { name: providerName, vendor: "customendpoint", apiKey: required("AI_API_KEY"), apiType: "chat-completions", models: [] };
    providers.push(provider);
  }
  provider.name = providerName;
  // Only the selected service appears in VS Code; other providers are re-added by their own switch.
  const isOurs = (entry: VsProvider): boolean => String(entry.name ?? "").startsWith("arc-b60--") || String(entry.name ?? "").startsWith("Arc B60 (");
  providers = providers.filter((entry) => entry === provider || !isOurs(entry));
  // Keep exactly one model per service so stale entries cannot pile up.
  const model: VsModel = {};
  provider.models = [model];
  const output = Math.min(8192, Math.floor(context / 4));
  const headroom = Math.min(4096, Math.floor(context / 8));
  Object.assign(model, {
    id: modelId,
    name: displayName(service, display),
    url,
    toolCalling: true,
    vision,
    streaming: true,
    maxInputTokens: service === "strata" ? Math.min(110000, context - output - headroom) : context - output - headroom,
    maxOutputTokens: output,
  });
  delete model.thinking;
  delete model.modelOptions;
  await mkdir(path.dirname(file), { recursive: true });
  if (original) await copyFile(file, `${file}.previous`);
  await writeFile(file, `${JSON.stringify(providers, null, 2)}\n`);
  // Copies for the repo. The API key is replaced with a placeholder; the server does not check it.
  const current = providers.filter(isOurs).map((entry) => ({ ...entry, apiKey: "local" }));
  await mkdir(path.join(root, "dist"), { recursive: true });
  await writeFile(path.join(root, "dist", "vscode.json"), `${JSON.stringify(current, null, 2)}\n`);
  const baseUrl = url.replace(/\/chat\/completions$/, "");
  // The request fields a client puts on every completion. A preset names them (see model--switch.params.ts); without a
  // preset, arcis keeps the loop cut this engine needs and every other engine sends nothing, because they never showed
  // the repetition loops and have their own model-card settings. Penalties are measured-harmful on this Qwen4
  // checkpoint (presence/frequency 0.3 broke the quality suite and did not fix live loops; see CHANGELOG), so the cut
  // is the engine's thinking budget - a field b70-serve honors from 1.5.2 that ends reasoning only when it overflows.
  const piConfig = {
    $schema: "https://pi.dev/schemas/models.schema.json",
    providers: {
      [`arc-b60--${service}`]: {
        baseUrl,
        api: "openai-completions",
        apiKey: "local",
        models: [{ id: modelId, name: displayName(service, display), reasoning: true, input: vision ? ["text", "image"] : ["text"], samplingParams }],
      },
    },
  };
  await writeFile(path.join(root, "dist", "pi.json"), `${JSON.stringify(piConfig, null, 2)}\n`);
  console.log(`VS Code: ${file}`);
  console.log(JSON.stringify(model, null, 2));
};

const updateEnv = async ({ modelId, port, version, extra = {} }: { modelId: string; port: number; version: string; extra?: Record<string, string> }): Promise<void> => {
  let content = await readFile(envFile, "utf8");
  for (const [name, value] of Object.entries({ AI_API_PORT: String(port), AI_API_URL: `http://\${AI_SERVER_HOST}:\${AI_API_PORT}/${version}`, AI_MODEL_ID: modelId, SPEED_TEST_MODEL: modelId, ...extra })) {
    const line = `${name}=${value}`;
    const pattern = new RegExp(`^${name}=.*$`, "m");
    content = pattern.test(content) ? content.replace(pattern, line) : `${content.trimEnd()}\n${line}\n`;
  }
  await writeFile(envFile, content);
};

const checkTts = async (url: string, modelId: string): Promise<void> => {
  const headers = { Authorization: `Bearer ${required("AI_API_KEY")}` };
  const health = await fetch(`${url.slice(0, -3)}/health`, { headers, signal: AbortSignal.timeout(10000) });
  if (!health.ok) throw new Error("speech model health check failed");
  const models = await fetch(`${url}/models`, { headers, signal: AbortSignal.timeout(10000) });
  if (!models.ok || !(await models.json() as { data?: Array<{ id?: string }> }).data?.some((model) => model.id === modelId)) {
    throw new Error(`${modelId} is missing from /models`);
  }
  console.log(`Health check passed: ${modelId}. Try: bun run tts "Hello"`);
};

const checkModel = async (url: string, modelId: string, service: string): Promise<void> => {
  const headers = { Authorization: `Bearer ${required("AI_API_KEY")}` };
  // openvino and xe-serve have no /health, and Xenithium answers it with a bare 200 and no body — b-line is a fork
  // of it and shares that /health — so for those four the model listing is the check.
  if (!["openvino", "xenithium", "xe-serve", "b-line"].includes(service)) {
    const health = await fetch(`${url.slice(0, -3)}/health`, { headers, signal: AbortSignal.timeout(10000) });
    if (!health.ok || (await health.json() as { status?: string }).status !== "ok") throw new Error(`${service} health check failed`);
  }
  const models = await fetch(`${url}/models`, { headers, signal: AbortSignal.timeout(10000) });
  if (!models.ok || !(await models.json() as { data?: Array<{ id?: string }> }).data?.some((model) => model.id === modelId)) {
    throw new Error(`${modelId} is missing from ${service} /models`);
  }
  const response = await fetch(`${url}/chat/completions`, {
    method: "POST",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({ model: modelId, messages: [{ role: "user", content: "Reply READY." }], max_tokens: 128, ...smokeFields(service, modelId) }),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok || !(await response.json() as { choices?: Array<{ message?: { content?: string } }> }).choices?.[0]?.message?.content?.trim()) {
    throw new Error(`${service} simple response check failed (HTTP ${response.status})`);
  }
  console.log(`Health and response checks passed: ${modelId}`);
};

type Preset = { service: Service; model: string; context: number; mtp: boolean; tested: boolean; mmproj?: string; profile?: string; tts?: boolean; note?: string; params?: RequestParams };
const presetsFile = path.join(import.meta.dir, "..", "..", "profiles", "model--switch.preset.yml");
const llamaProfilesDir = path.join(import.meta.dir, "..", "..", "profiles", "llama");
const samplingKeys = { temperature: [0, 2], top_p: [0, 1], top_k: [1, 1000], min_p: [0, 1], presence_penalty: [-100, 100], repeat_penalty: [0, 100] } as const;
type SamplingKey = keyof typeof samplingKeys;
type LlamaProfile = { gguf?: string; sampling?: Partial<Record<SamplingKey, number>> };

/**
 * The server-flag list for a GGUF: the `sampling` block of the llama profile yml whose `gguf` matches it, or "-"
 * (llama-server defaults) when no profile carries flags for it. The profile ymls are the single source for sampling.
 */
const samplingFor = async (file: string): Promise<string> => {
  const names = await readdir(llamaProfilesDir).catch(() => [] as string[]);
  for (const name of names.filter((entry) => entry.endsWith(".yml")).sort()) {
    const profile = await loadYaml<LlamaProfile>(path.join(llamaProfilesDir, name));
    if (profile.gguf !== file || !profile.sampling) continue;
    const sampling = profile.sampling;
    const parts = Object.entries(samplingKeys).map(([key, range]): string | null => {
      const value = sampling[key as SamplingKey];
      if (value === undefined) return null;
      if (!Number.isFinite(value) || value < range[0] || value > range[1]) throw new Error(`profiles/llama/${name} sampling.${key} must be a number in ${range[0]}..${range[1]}`);
      return `${key}=${value}`;
    });
    return parts.filter((part): part is string => part !== null).join(" ") || "-";
  }
  return "-";
};

const loadPresets = async (): Promise<Record<string, Preset>> => {
  const data = await loadYaml<Record<string, Preset | string>>(presetsFile);
  return Object.fromEntries(Object.entries(data).filter((entry): entry is [string, Preset] => typeof entry[1] !== "string"));
};

const main = async (): Promise<void> => {
  const options = process.argv.slice(2);
  if (options.includes("--list-presets")) {
    for (const [name, preset] of Object.entries(await loadPresets())) {
      const measured = preset.tested ? "tested" : "untested";
      console.log(`${name.padEnd(28)} ${preset.service.padEnd(6)} ctx ${String(preset.context).padStart(6)}  MTP ${preset.mtp ? "on " : "off"}  ${measured.padEnd(7)} ${preset.model.split("/").pop()}${preset.params ? `  ${paramsText(preset.params)}` : ""}${preset.note ? ` - ${preset.note}` : ""}`);
    }
    return;
  }
  const host = sshHost();
  // Everything runs on the server through the root helper, so output streams while it works: a download or an engine
  // start takes minutes and a silent switch looks like a hang.
  const helper = async (args: string[], script?: string): Promise<string> =>
    requireSuccess(host, await runRemote({ host, args, script, live: true }));
  const download = async (repo: string, file: string, script: string): Promise<string> =>
    helper(["bash", "-s", "--", repo, file, repo.split("/")[0]], script);
  const benchmark = options.includes("--benchmark");
  const presetName = options.find((arg) => arg.startsWith("--preset="))?.slice(9);
  const contextArg = options.find((arg) => arg.startsWith("--context="))?.slice(10);
  const profileArg = options.find((arg) => arg.startsWith("--profile="))?.slice(10);
  const preset = presetName ? (await loadPresets())[presetName] : undefined;
  if (presetName && !preset) throw new Error(`Unknown preset ${presetName}; run bun run switch -- --list-presets`);
  // 128k is the default everywhere: a switch without --context runs the preset's own context, else the preferred rung.
  // Only the llama branch read the preset context before; runner services fell through to the runner's startup default.
  const presetContext = preset ? String(preset.context) : undefined;
  const defaultContext = String(preferredContext);
  if (preset) {
    // A preset sets service, model and llama settings; the env values below are read by the llama branch.
    Bun.env.MODEL_CONTEXT_TOKENS = String(preset.context);
    Bun.env.MODEL_MTP = preset.mtp ? "1" : "0";
    if (preset.profile) {
      if (!/^[a-z0-9][a-z0-9-]*$/.test(preset.profile)) throw new Error(`preset ${presetName} profile must be a lowercase name such as qwen4`);
    }
    if (preset.mmproj) {
      const projector = /^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+\.gguf)$/i.exec(preset.mmproj);
      if (!projector) throw new Error("preset mmproj must be owner/repo/file.gguf");
      Bun.env.HF_MMPROJ_REPO = projector[1];
      Bun.env.HF_MMPROJ_FILE = projector[2];
    }
    console.log(`Preset ${presetName}: ${preset.service} ${preset.model} ctx=${contextArg ?? preset.context} MTP=${preset.mtp ? 1 : 0} params: ${paramsText(preset.params)} (${preset.tested && (!contextArg || Number(contextArg) === preset.context) ? "tested" : "untested"})${preset.note ? ` - ${preset.note}` : ""}`);
  }
  const service = preset?.service ?? options.find((arg) => arg.startsWith("--service="))?.slice(10) ?? "llama";
  const modelArg = preset?.model ?? options.find((arg) => arg.startsWith("--model="))?.slice(8);
  const allowed = (arg: string) => arg === "--benchmark" || arg.startsWith("--service=") || arg.startsWith("--model=") || arg.startsWith("--preset=") || arg.startsWith("--profile=") || arg.startsWith("--context=");
  const knownContext = contextSizes.some((size) => String(size) === contextArg);
  if (options.some((arg) => !allowed(arg)) || !(services as readonly string[]).includes(service) || (modelArg !== undefined && !modelArg) || (contextArg !== undefined && (service === "openvino" || !knownContext))) {
    throw new Error(`Usage: --preset=NAME | --service=${services.join("|")} [--model=MODEL] [--context=${contextSizes.join("|")} (not for openvino)] [--profile=NAME (llama.cpp only)] | --list-presets`);
  }
  if (contextArg && service === "llama") Bun.env.MODEL_CONTEXT_TOKENS = contextArg;
  // High is the default reasoning for every model: it sits underneath a preset's own `params`, so a
  // preset that names no effort still gets `reasoning_effort: high` (arcis keeps the loop cut too). b-line
  // is the exception: its Muse template puts any effort field entirely in `reasoning` and leaves
  // `content` empty, so it takes no default effort - the smoke check asks for thinking off instead.
  const defaultParams: RequestParams | undefined = service === "b-line" ? undefined : { reasoning_effort: "high" };
  const params = validateParams(presetName ?? `--service=${service}`, preset?.params ? { ...defaultParams, ...preset.params } : service === "arcis" ? { ...defaultParams, thinking_budget_tokens: 8192 } : defaultParams);
  const port = 8080;
  const version = service === "openvino" ? "v3" : "v1";
  const url = `http://${required("AI_SERVER_HOST")}:${port}/${version}`;
  let id: string;
  let context: number;
  let description: string;
  let vision = false;
  let details = "";
  let extraEnv: Record<string, string> = {};
  // The {server}--{engine}--{author}--{model}--{quant} label the clients show; each branch fills in what it knows.
  let display: DisplayParts = { model: "" };

  if (service === "llama") {
    if (modelArg) {
      const match = /^([A-Za-z0-9._-]+\/[A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+\.gguf)$/i.exec(modelArg);
      if (!match) throw new Error("llama --model must be owner/repo/file.gguf");
      Bun.env.HF_MODEL_REPO = match[1];
      Bun.env.HF_MODEL_FILE = match[2];
      extraEnv = { HF_MODEL_REPO: match[1], HF_MODEL_FILE: match[2] };
    }
    const model = modelSpec("HF_MODEL_REPO", "HF_MODEL_FILE");
    context = Number(required("MODEL_CONTEXT_TOKENS"));
    if (!(contextSizes as readonly number[]).includes(context)) {
      throw new Error(`MODEL_CONTEXT_TOKENS must be one of ${contextSizes.join(", ")}`);
    }
    const mtp = Bun.env.MODEL_MTP || "0";
    if (mtp !== "0" && mtp !== "1") throw new Error("MODEL_MTP must be 0 or 1");
    // Keep .env in step with the served settings, so a later plain switch uses the same values.
    extraEnv = { ...extraEnv, MODEL_CONTEXT_TOKENS: String(context), MODEL_MTP: mtp };
    const projectorRepo = Bun.env.HF_MMPROJ_REPO?.trim() ?? "";
    const projectorFile = Bun.env.HF_MMPROJ_FILE?.trim() ?? "";
    if (Boolean(projectorRepo) !== Boolean(projectorFile)) throw new Error("Set both HF_MMPROJ_REPO and HF_MMPROJ_FILE, or neither");
    const projector = projectorRepo ? modelSpec("HF_MMPROJ_REPO", "HF_MMPROJ_FILE") : null;
    console.log(`Target: ${model.repo}/${model.file}`);
    await download(model.repo, model.file, downloadScript);
    if (projector) await download(projector.repo, projector.file, downloadScript);
    const sampling = await samplingFor(model.file);
    // A preset may ask for a helper-side flag set (the Qwen4 engram/expert flags); the helper only accepts the names
    // it defines itself, so anything else fails there with its own list.
    const profile = profileArg ?? preset?.profile ?? "";
    if (profile && !/^[a-z0-9][a-z0-9-]*$/.test(profile)) throw new Error("--profile must be a lowercase name such as qwen4");
    // ssh joins argv into one shell line, so the space-separated sampling list must be quoted.
    const samplingArg = sampling === "-" ? "-" : `'${sampling}'`;
    await helper(["sudo", "-n", HELPER, "--service", "llama", model.local, String(context), mtp, projector?.local ?? "-", samplingArg, ...(profile ? [`--profile=${profile}`] : [])]);
    id = `/models/${model.local}`;
    description = `${model.repo}/${model.file}`;
    display = { author: model.repo.split("/")[0], ...splitQuant(model.file.replace(/\.gguf$/i, "")) };
    vision = Boolean(projector);
    details = `; MTP: ${mtp}; projector: ${projector?.local ?? "none"}`;
  } else if (service === "xenithium") {
    // No default: the runner tags installed on the server are unknown until a model is downloaded.
    if (!modelArg) throw new Error("xenithium requires --model=RUNNER_TAG; list what is installed with: ssh <host> ls /models/Xenithium/run-*.sh");
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(modelArg)) throw new Error(`xenithium --model must be an installed runner tag such as qwen4-35b-a3b-w4a16, got ${modelArg}`);
    const result = await helper(["sudo", "-n", HELPER, "--service", "xenithium", modelArg, ...(contextArg ? [contextArg] : presetContext ? [presetContext] : [defaultContext])]);
    id = result.match(/MODEL_ID=(.+)/)?.[1]?.trim() ?? "";
    context = Number(result.match(/CONTEXT=(\d+)/)?.[1]);
    if (!id || !context) throw new Error("xenithium helper did not report model ID and context; install the runner as described in content/setup.md");
    description = modelArg;
    display = splitQuant(modelArg);
  } else if (service === "b-line") {
    // B-Line is a fork of Xenithium, so its runner tags follow the same shape as xenithium's; the helper reads the
    // model id and context from the runner's XEN_* settings, same as for xenithium.
    if (!modelArg) throw new Error("b-line requires --model=RUNNER_TAG; list what is installed with: ssh <host> ls /models/b-line/run-*.sh");
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(modelArg)) throw new Error(`b-line --model must be an installed runner tag such as muse-glimmer-w4-g32, got ${modelArg}`);
    const result = await helper(["sudo", "-n", HELPER, "--service", "b-line", modelArg, ...(contextArg ? [contextArg] : presetContext ? [presetContext] : [defaultContext])]);
    id = result.match(/MODEL_ID=(.+)/)?.[1]?.trim() ?? "";
    context = Number(result.match(/CONTEXT=(\d+)/)?.[1]);
    if (!id || !context) throw new Error("b-line helper did not report model ID and context; install the runner as described in content/setup.md");
    description = modelArg;
    display = splitQuant(modelArg);
  } else if (service === "xe-serve") {
    // No default: the runner tags installed on the server are unknown until a checkpoint is downloaded.
    if (!modelArg) throw new Error("xe-serve requires --model=RUNNER_TAG; list what is installed with: ssh <host> ls /models/xe-serve/run-*.sh");
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(modelArg)) throw new Error(`xe-serve --model must be an installed runner tag such as qwen4-35b-exl3-3.65, got ${modelArg}`);
    const result = await helper(["sudo", "-n", HELPER, "--service", "xe-serve", modelArg, ...(contextArg ? [contextArg] : presetContext ? [presetContext] : [defaultContext])]);
    id = result.match(/MODEL_ID=(.+)/)?.[1]?.trim() ?? "";
    context = Number(result.match(/CONTEXT=(\d+)/)?.[1]);
    if (!id || !context) throw new Error("xe-serve helper did not report model ID and context; install the runner as described in content/code_generation/INSTALL.md");
    description = modelArg;
    display = splitQuant(modelArg);
  } else if (service === "inferzero") {
    // inferzero serves GGUF checkpoints through a runner tag; the helper reads the model id and context from the
    // runner's INFERZERO_* settings, same shape as xenithium and xe-serve.
    if (!modelArg) throw new Error("inferzero requires --model=RUNNER_TAG; list what is installed with: ssh <host> ls /models/inferzero/run-*.sh");
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(modelArg)) throw new Error(`inferzero --model must be an installed runner tag such as qwen3.5-4b, got ${modelArg}`);
    const result = await helper(["sudo", "-n", HELPER, "--service", "inferzero", modelArg, ...(contextArg ? [contextArg] : presetContext ? [presetContext] : [defaultContext])]);
    id = result.match(/MODEL_ID=(.+)/)?.[1]?.trim() ?? "";
    context = Number(result.match(/CONTEXT=(\d+)/)?.[1]);
    if (!id || !context) throw new Error("inferzero helper did not report model ID and context; install the runner as described in content/code_generation/INSTALL.md");
    description = modelArg;
    display = splitQuant(modelArg);
  } else if (service === "strata") {
    // The registry is the single source of truth for the family:quant set, the server tag and each model's hardware
    // ceiling. An unknown spec - or a family paired with the wrong quant - is refused here instead of reaching the
    // helper as a confusing FileNotFoundError; the adding-new-engines-or-models skill walks through adding one.
    const selected = modelArg ?? defaultStrataSpec;
    const strataModel = strataModelFor(selected);
    // 128k is the default everywhere: a strata switch without --context takes the recommended rung, clamped to the
    // registry's hardware ceiling, so the base config's smaller --max-context can never come up unannounced.
    const wantedContext = Number(contextArg ?? presetContext ?? preferredContext);
    const strataContext = String(strataModel.maxContext === undefined ? wantedContext : Math.min(wantedContext, strataModel.maxContext));
    const colon = strataModel.spec.indexOf(":");
    const family = strataModel.spec.slice(0, colon);
    const quant = strataModel.spec.slice(colon + 1);
    const tag = strataModel.tag;
    // Hardware ceiling: the 131K KV cache does not fit beside Inkling's 14.62 GiB of experts on the 24 GB B60, so the
    // engine exits before it is ready (Dec 6, 11:03). Refuse instead of leaving the server without a model.
    if (contextArg && strataModel.maxContext !== undefined && Number(contextArg) > strataModel.maxContext) {
      throw new Error(`Strata ${selected} cannot run context ${contextArg} on this hardware; the maximum is ${strataModel.maxContext}. Use: bun run switch --service=strata --model=${selected} --context=${strataModel.maxContext}`);
    }
    // Engine capability gate (the adding-new-engines-or-models skill): a pack can be perfectly wired and still fail
    // to load because the installed engine predates its expert codecs - the 2026-12-17 GSQ-RCO incident died exactly
    // here, as "strata.service stopped during startup", after the helper had already rewritten the unit. Read the
    // registry's `requires` floor against the engine version actually installed on the server and refuse with the
    // update command before touching any unit. An engine that is not installed yet passes: a fresh install pulls
    // the current one on first start.
    if (strataModel.requires) {
      const shape = strataModel.requires.component.replace(/^strata-/, "").replaceAll("-", "_");
      const listing = await helper([`ls -1 "$HOME/.local/share/strata/components/shapes/${shape}/engine" 2>/dev/null || true`]);
      const installed = listing
        .split(/\r?\n/)
        .map((line) => /^(\d+\.\d+\.\d+)-/.exec(line.trim())?.[1])
        .filter((version): version is string => version !== undefined)
        .sort((left, right) => compareEngineVersions(left, right))
        .at(-1);
      if (installed && compareEngineVersions(installed, strataModel.requires.minVersion) < 0) {
        throw new Error(
          `Strata engine ${installed} is installed for ${strataModel.requires.component}, but ${selected} needs ${strataModel.requires.minVersion} or newer: ` +
            `${strataModel.requires.why}. Update the engine first with: bun run update:engine:strata ` +
            `(it stops the serving services, saves a rollback state, and starts them again after)`,
        );
      }
    }
    const setup = `set -euo pipefail
cd /models/Strata
if [ ! -x "run-${tag}.sh" ]; then
  if [ "$1" = "inkling-2-mini" ]; then
    echo 'Inkling SQ-20 is not installed for the service. Install it with Strata and link its config and runner into /models/Strata; see content/setup.md.' >&2
    exit 1
  fi
  if [ "$1" = "qwen4" ]; then
    echo 'Qwen4 is not installed for the service. Download the UD-Q4_K_XL shards to /models/Strata-data/models/qwen4-35b-a3b and run strata launch --family qwen4-35b-a3b --model UD-Q4_K_XL --model-path /models/Strata-data/models/qwen4-35b-a3b; see content/setup.md.' >&2
    exit 1
  fi
  if [ "$1" = "qwen4-gsq" ]; then
    echo 'The GSQ-RCO IQ3_XXS pack is not installed for the service. Run /models/Strata-data/models/qwen4-gsq-iq3xxs/dl.sh, then split and pack the trunk as described in content/setup.md; see the December 2026 section.' >&2
    exit 1
  fi
  ./setup.sh --setup --backend sycl --yes --family "$1" --model "$2" --context 131072 --vision no --data-dir /models/Strata-data --host 0.0.0.0 --no-start
  for file in "strata-${tag}.json" "run-${tag}.sh"; do
    if [ ! -e "$file" ] && [ -e "terminal/$file" ]; then ln -s "terminal/$file" "$file"; fi
  done
  python3 - "strata-${tag}.json" <<'PY'
import json, sys
from pathlib import Path
p = Path(sys.argv[1])
c = json.loads(p.read_text())
c['sampling'] = {'temperature': 1.0, 'top_p': 0.95, 'top_k': 20, 'repeat_penalty': 1.05, 'repeat_last_n': 256}
c['reasoning_budget_tokens'] = 4096
c['reasoning_loop_recovery'] = 'recover'
p.write_text(json.dumps(c, indent=2))
PY
fi
if [ "$3" != "0" ]; then
  python3 - "$4" "$3" <<'PY'
import json, sys
from pathlib import Path
tag, context = sys.argv[1:]
source = Path(f'strata-{tag}.json')
runner = Path(f'run-{tag}.sh')
variant = Path(f'strata-{tag}-ctx{context}.json')
variant_runner = Path(f'run-{tag}-ctx{context}.sh')
if variant.exists() != variant_runner.exists():
    raise RuntimeError(f'Incomplete Strata variant for {tag} context {context}; remove the incomplete variant and retry')
if not variant.exists():
    settings = json.loads(source.read_text())
    args = settings['args']
    args[args.index('--max-context') + 1] = int(context)
    command = runner.read_text()
    old = str(source.resolve())
    if command.count(old) != 1:
        raise ValueError(f'Expected one config path in {runner}')
    variant.write_text(json.dumps(settings, indent=2))
    variant_runner.write_text(command.replace(old, f'/models/Strata/{variant.name}'))
    variant_runner.chmod(0o755)
else:
    settings = json.loads(variant.read_text())
    args = settings['args']
    if int(args[args.index('--max-context') + 1]) != int(context):
        raise ValueError(f'Wrong context in {variant}; correct the file before retrying')
PY
fi
`;
    await helper(["bash", "-s", "--", family, quant, strataContext, tag], setup);
    const result = await helper(["sudo", "-n", HELPER, "--service", "strata", `${tag}-ctx${strataContext}`]);
    id = result.match(/MODEL_ID=(.+)/)?.[1]?.trim() ?? "";
    context = Number(result.match(/CONTEXT=(\d+)/)?.[1]);
    if (!id || !context) throw new Error("Strata helper did not report model ID and context");
    // Name the variant that actually came up: the ctx variant is always built now, so the served context is the one
    // the menu recommends (clamped to the hardware ceiling) unless --context said otherwise.
    description = `${selected}${details ? ` ${details}` : ""} as ${tag}-ctx${strataContext}`;
    // The registry label is `author/repo (quant)`; the spec already carries the quant, so take author+model from it.
    const label = strataModel.label.replace(/ \(.*\)$/, "");
    const slash = label.indexOf("/");
    display = slash > 0 ? { author: label.slice(0, slash), model: label.slice(slash + 1), quant } : { model: family, quant };
  } else if (service === "arcis") {
    // Same shape as xe-serve: the installed runner tags on the server decide what can be served, and the runner's own
    // ARCIS_MAX_CONTEXT is the ceiling the helper enforces.
    if (!modelArg) throw new Error("arcis requires --model=RUNNER_TAG; list what is installed with: ssh <host> ls /models/arcis/run-*.sh");
    if (!/^[a-z0-9][a-z0-9._-]*$/.test(modelArg)) throw new Error(`arcis --model must be an installed runner tag such as qwen4-35b-w4a16, got ${modelArg}`);
    const result = await helper(["sudo", "-n", HELPER, "--service", "arcis", modelArg, ...(contextArg ? [contextArg] : presetContext ? [presetContext] : [defaultContext])]);
    id = result.match(/MODEL_ID=(.+)/)?.[1]?.trim() ?? "";
    context = Number(result.match(/CONTEXT=(\d+)/)?.[1]);
    if (!id || !context) throw new Error("arcis helper did not report model ID and context; install the runner as described in content/code_generation/INSTALL.md");
    description = modelArg;
    display = splitQuant(modelArg);
  } else {
    if (service !== "openvino") throw new Error(`unknown service ${service}; use --service=${services.join("|")}`);
    if (!modelArg) throw new Error("openvino requires --model=OpenVINO/REPO; the archived service has no default pack any more");
    const selected = modelArg;
    if (!selected.startsWith("OpenVINO/") || !safeRepo.test(selected)) throw new Error("openvino --model must be an OpenVINO/REPO Hugging Face model");
    const result = await helper(["sudo", "-n", HELPER, "--service", "openvino", selected]);
    id = result.match(/MODEL_ID=(.+)/)?.[1]?.trim() ?? selected;
    context = Number(Bun.env.MODEL_CONTEXT_TOKENS || preferredContext);
    description = selected;
    display = { author: selected.split("/")[0], ...splitQuant(selected.split("/")[1] ?? selected) };
  }
  if (preset?.tts) {
    await checkTts(url, id);
    console.log(`Selected ${service}: ${description}${details}; .env and VS Code left unchanged (speech model)`);
    return;
  }
  await checkModel(url, id, service);
  // Record what actually ran in the matching profile yml (preset name, Strata spec or runner tag locate it).
  const identifier = presetName ?? modelArg ?? "";
  const profileFile = await profileFileFor(service, identifier);
  if (profileFile) await recordSwitch(profileFile, identifier, context);
  if (benchmark) {
    console.log(`Selected ${service}: ${description}${details}; client settings left unchanged`);
    return;
  }
  await updateEnv({ modelId: id, port, version, extra: extraEnv });
  Bun.env.AI_API_URL = url;
  Bun.env.AI_MODEL_ID = id;
  Bun.env.SPEED_TEST_MODEL = id;
  await updateVsCode({ modelId: id, context, vision, service, url, samplingParams: params, display });

  console.log(`Selected ${service}: ${description}${details}; request params: ${paramsText(params)}`);
};

main().catch((error) => {
  console.error(`\nModel workflow failed: ${(error as Error).message}`);
  process.exitCode = 1;
});
