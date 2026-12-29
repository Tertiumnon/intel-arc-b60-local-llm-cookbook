#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { required } from "../env--read/env--read";
import { displayNameFromId, engineFromOwnedBy } from "../model--switch/model--switch.display";

/**
 * pi--setup.ts
 * Point the Pi coding agent at the model the Arc B60 server is serving now.
 * Reads AI_API_URL and AI_API_KEY from .env, asks the server for its model and
 * context, and re-saves this GPU's provider block with only the served model:
 * models an earlier run on this provider wrote are dropped, and so is a block an
 * earlier engine switch left under a different arc-b60--* key, because one model is
 * active per GPU host. Other providers (e.g. the other GPU's) pass through
 * untouched; old files are kept as .previous.
 *
 * Usage: bun run pi
 * Then:  pi
 */

// llama.cpp and Strata report meta.n_ctx; Xenithium reports max_model_len. `owned_by` names the engine on some
// engines only; when it is absent the display name is just the served id (see model--switch.display.ts).
type ServerModel = { id: string; meta?: { n_ctx?: number }; max_model_len?: number; owned_by?: string };

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

const fetchModel = async (baseUrl: string, apiKey: string): Promise<ServerModel> => {
  const response = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new Error(`GET ${baseUrl}/models returned ${response.status} - check the server and AI_API_URL`);
  const { data } = (await response.json()) as { data: ServerModel[] };
  if (!data.length) throw new Error(`No model loaded at ${baseUrl} - run a bun run switch:* command first`);
  return data[0];
};

// Some chat templates reject certain reasoning_effort values with HTTP 400. The live Xenithium Qwen4 template
// (template_qwen4.cpp) takes xhigh/high/low/off plus the aliases medium/minimal/none and nothing else; the
// checkpoint's compat jinja takes only xhigh/high/low/off (verified 2026-12-26, recorded in
// scripts/model--quality/model--quality.reasoning.ts).
const probeThinkingLevel = async (baseUrl: string, apiKey: string, modelId: string, level: string): Promise<boolean> => {
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST", headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: modelId, messages: [{ role: "user", content: "hi" }], max_tokens: 1, reasoning_effort: level, stream: false }),
    signal: AbortSignal.timeout(30000),
  });
  if (response.status === 400) return false;
  if (!response.ok) throw new Error(`reasoning_effort probe failed (HTTP ${response.status}) - check the server`);
  await response.body?.cancel();
  return true;
};

const pickThinkingLevel = async (baseUrl: string, apiKey: string, modelId: string): Promise<ThinkingLevel> => {
  // High first: the default for every model. Fall back only when a template rejects it.
  for (const level of ["high", "medium", "low"] as const) {
    if (await probeThinkingLevel(baseUrl, apiKey, modelId, level)) return level;
  }
  return "off";
};

// Reasoning tokens count against the output budget: with thinking enabled (the probe picks high
// first, and Qwen4's template defaults an absent effort to high, so users run high) a low cap truncates the
// visible reply.
// The compat field below makes Pi send llama.cpp's per-request thinking_budget_tokens, so
// reasoning is capped (16384 at high by Pi's default budgets) and the answer keeps its room.
const MAX_OUTPUT_TOKENS = 32768;

const baseUrl = required("AI_API_URL");
const apiKey = required("AI_API_KEY");
const model = await fetchModel(baseUrl, apiKey);
const contextWindow = model.meta?.n_ctx ?? model.max_model_len;
if (!contextWindow) throw new Error(`Server did not report a context size for ${model.id} - Pi needs it for compaction`);
const thinkingLevel = await pickThinkingLevel(baseUrl, apiKey, model.id);

const file = path.join(homedir(), ".pi", "agent", "models.json");
const settingsFile = path.join(homedir(), ".pi", "agent", "settings.json");

// Merge into the existing models.json rather than replacing it: a model
// written by an earlier `bun run pi` stays selectable in Pi even after the
// server switches to a different one. Only the entry for the served id is
// replaced (its context may have changed); other providers pass through.
type PiProvider = { models?: unknown; [key: string]: unknown };
const readModelsFile = async (): Promise<Record<string, unknown>> => {
  if (!existsSync(file)) return { $schema: "https://pi.dev/schemas/models.schema.json", providers: {} };
  const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid Pi models in ${file} - fix the JSON object before running setup`);
  }
  const providers = (parsed as { providers?: unknown }).providers;
  if (providers !== undefined && (!providers || typeof providers !== "object" || Array.isArray(providers))) {
    throw new Error(`Invalid Pi providers in ${file} - fix the JSON object before running setup`);
  }
  return parsed as Record<string, unknown>;
};
const existing = await readModelsFile();
const providers = (existing.providers as Record<string, PiProvider> | undefined) ?? {};
// Only the served model is stored per provider: switching re-saves this GPU's entry and drops what it no longer
// serves; other providers (e.g. the other GPU's) pass through. The provider carries the engine when /models names
// one (`arc-b60--xenithium`); without one it stays `arc-b60`. A previous block's unknown fields merge into the new
// key (`...arcB60` below), but every stale arc-b60 key itself is dropped - see liveProviders.
const engine = engineFromOwnedBy(model.owned_by);
const providerKey = engine ? `arc-b60--${engine}` : "arc-b60";
const arcB60 = providers[providerKey] ?? providers["arc-b60"] ?? {};
if (arcB60.models !== undefined && !Array.isArray(arcB60.models)) {
  throw new Error(`Invalid ${providerKey} models in ${file} - models must be an array before running setup`);
}
// The host serves one model at a time, so a block an earlier engine switch left behind (arc-b60--b70 when the
// server now runs xenithium) is dead weight: drop every arc-b60 key except the one being written.
const isArcB60Key = (key: string): boolean => key === "arc-b60" || key.startsWith("arc-b60--");
const liveProviders = Object.fromEntries(Object.entries(providers).filter(([key]) => !isArcB60Key(key) || key === providerKey));
const settings: unknown = existsSync(settingsFile) ? JSON.parse(await readFile(settingsFile, "utf8")) : {};
if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
  throw new Error(`Invalid Pi settings in ${settingsFile} - fix the JSON object before running setup`);
}
// Thinking levels follow the served model: drop this host's stale levels (every arc-b60--* key, including
// earlier engines' and this provider's non-served models), keep other providers' (the other GPU).
const priorLevels = (settings as { modelThinkingLevels?: Record<string, ThinkingLevel> }).modelThinkingLevels ?? {};
const modelThinkingLevels: Record<string, ThinkingLevel> = Object.fromEntries(Object.entries(priorLevels).filter(([key]) => !isArcB60Key(key.split("/", 1)[0] ?? "")));
modelThinkingLevels[`${providerKey}/${model.id}`] = thinkingLevel;
const servedModel = {
  id: model.id,
  name: displayNameFromId(engineFromOwnedBy(model.owned_by), model.id),
  reasoning: true,
  input: ["text"],
  contextWindow,
  maxTokens: Math.min(MAX_OUTPUT_TOKENS, Math.floor(contextWindow / 4)),
  compat: { thinkingTokenBudgetField: "thinking_budget_tokens" },
  // Loop fix, arcis only, per request: b70-serve names the served model after the HF repo id it was started with
  // (no --served-model-name in the runner), so the repo-id prefix is the marker for the Qwen4 checkpoint - and
  // owned_by "b70" is the engine token the same server reports on /models, which covers models it serves under
  // other repo ids (Muse Glimmer). Penalties are measured-harmful on this checkpoint (presence/frequency 0.3 broke
  // the quality suite and did not fix live loops; see CHANGELOG), so the cut is the engine's thinking budget - a
  // field b70-serve honors from 1.5.2 - capped at 8,192 tokens per response; it only binds when reasoning overflows
  // and forces the model to answer. Other engines get no sampling fields; they never showed the loops and keep
  // their model-card settings. Untested until the next session on arcis.
  samplingParams: engine === "b70" || model.id.startsWith("urakozz/") ? { thinking_budget_tokens: 8192 } : undefined,
};
// One active model per GPU: re-save this provider with only the served model.
const models = [servedModel];
const config: Record<string, unknown> = {
  ...existing,
  $schema: existing.$schema ?? "https://pi.dev/schemas/models.schema.json",
  providers: {
    ...liveProviders,
    [providerKey]: {
      ...arcB60,
      baseUrl,
      api: "openai-completions",
      apiKey,
      models,
    },
  },
};
await mkdir(path.dirname(file), { recursive: true });
if (existsSync(file)) await copyFile(file, `${file}.previous`);
if (existsSync(settingsFile)) await copyFile(settingsFile, `${settingsFile}.previous`);
await writeFile(file, `${JSON.stringify(config, null, 2)}\n`);
await writeFile(settingsFile, `${JSON.stringify({ ...settings, defaultProvider: providerKey, defaultModel: model.id, modelThinkingLevels }, null, 2)}\n`);
console.log(`Pi: ${file}\nDefault model: ${providerKey}/${model.id}\nThinking level: ${thinkingLevel}`);
