#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

/**
 * pi--setup.ts
 * Point the Pi coding agent at the model the Arc B60 server is serving now.
 * Reads AI_API_URL and AI_API_KEY from .env, asks the server for its model and
 * context, and updates Pi's model and default selection (old files are kept as .previous).
 *
 * Usage: bun run pi
 * Then:  pi
 */

const required = (name: string): string => {
  const value = Bun.env[name];
  if (!value) throw new Error(`Missing env ${name} - set it in .env`);
  return value;
};

// llama.cpp and Strata report meta.n_ctx; Xenithium reports max_model_len.
type ServerModel = { id: string; meta?: { n_ctx?: number }; max_model_len?: number };

type ThinkingLevel = "off" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max";

const fetchModel = async (baseUrl: string, apiKey: string): Promise<ServerModel> => {
  const response = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!response.ok) throw new Error(`GET ${baseUrl}/models returned ${response.status} - check the server and AI_API_URL`);
  const { data } = (await response.json()) as { data: ServerModel[] };
  if (!data.length) throw new Error(`No model loaded at ${baseUrl} - run a bun run switch:* command first`);
  return data[0];
};

// Some chat templates reject certain reasoning_effort values with HTTP 400 (Qwen4 accepts only low/high/xhigh).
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
  for (const level of ["medium", "high", "low"] as const) {
    if (await probeThinkingLevel(baseUrl, apiKey, modelId, level)) return level;
  }
  return "off";
};

// Reasoning tokens count against the output budget: with thinking enabled (Qwen4 only
// accepts low/high/xhigh, so users run high) a low cap truncates the visible reply.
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
const settings: unknown = existsSync(settingsFile) ? JSON.parse(await readFile(settingsFile, "utf8")) : {};
if (!settings || typeof settings !== "object" || Array.isArray(settings)) {
  throw new Error(`Invalid Pi settings in ${settingsFile} - fix the JSON object before running setup`);
}
const modelThinkingLevels = { ...(settings as { modelThinkingLevels?: Record<string, ThinkingLevel> }).modelThinkingLevels, [`arc-b60/${model.id}`]: thinkingLevel };
const config = {
  $schema: "https://pi.dev/schemas/models.schema.json",
  providers: {
    "arc-b60": {
      baseUrl,
      api: "openai-completions",
      apiKey,
      models: [
        {
          id: model.id,
          name: `${model.id} (Arc B60)`,
          reasoning: true,
          input: ["text"],
          contextWindow,
          maxTokens: Math.min(MAX_OUTPUT_TOKENS, Math.floor(contextWindow / 4)),
          compat: { thinkingTokenBudgetField: "thinking_budget_tokens" },
          // Loop fix, arcis only: arcis serves under the repo id (no --served-model-name in the runner), and 1.9.1 has no
          // server-side sampling defaults (--override-generation-config is upstream but unreleased), so per-request is the
          // only carrier. Values are the author's loop-fix set from docs/17-running-models.md (temperature 0.6,
          // presence_penalty 1.5); live testing on 2026-12-16 showed 0.3/0.3 did not break the Qwen4 thinking loops there.
          // Other engines keep the mild penalties; engines without these fields ignore them. Untested until the next session.
          samplingParams: model.id.startsWith("urakozz/")
            ? { temperature: 0.6, presence_penalty: 1.5 }
            : { presence_penalty: 0.3, frequency_penalty: 0.3 },
        },
      ],
    },
  },
};

await mkdir(path.dirname(file), { recursive: true });
if (existsSync(file)) await copyFile(file, `${file}.previous`);
if (existsSync(settingsFile)) await copyFile(settingsFile, `${settingsFile}.previous`);
await writeFile(file, `${JSON.stringify(config, null, 2)}\n`);
await writeFile(settingsFile, `${JSON.stringify({ ...settings, defaultProvider: "arc-b60", defaultModel: model.id, modelThinkingLevels }, null, 2)}\n`);
console.log(`Pi: ${file}\nDefault model: ${model.id}\nThinking level: ${thinkingLevel}`);
