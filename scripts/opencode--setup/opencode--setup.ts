#!/usr/bin/env bun
import { existsSync } from "node:fs";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";
import { required } from "../env--read/env--read";
import { displayNameFromId, engineFromOwnedBy } from "../model--switch/model--switch.display";

/**
 * opencode--setup.ts
 * Point opencode at the model the Arc B60 server is serving now.
 * Reads AI_API_URL and AI_API_KEY from .env, asks the server for its model and
 * context, and adds or updates it in opencode's config (~/.config/opencode/opencode.json,
 * old file kept as .previous). The provider/model name uses the shared
 * {server}--{engine}--{author}--{model}--{quant} scheme (see model--switch.display.ts);
 * the model key stays the server's own id, which a request must match exactly.
 *
 * Usage: bun run opencode
 * Then:  opencode
 */

// llama.cpp and Strata report meta.n_ctx; Xenithium reports max_model_len.
type ServerModel = { id: string; meta?: { n_ctx?: number }; max_model_len?: number; owned_by?: string };

const baseUrl = required("AI_API_URL");
const apiKey = required("AI_API_KEY");
const response = await fetch(`${baseUrl}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
if (!response.ok) throw new Error(`GET ${baseUrl}/models returned ${response.status} - check the server and AI_API_URL`);
const { data } = (await response.json()) as { data: ServerModel[] };
if (!data.length) throw new Error(`No model loaded at ${baseUrl} - run a bun run switch:* command first`);
const model = data[0]!;
const contextWindow = model.meta?.n_ctx ?? model.max_model_len;
if (!contextWindow) throw new Error(`Server did not report a context size for ${model.id} - opencode needs it`);

const file = path.join(homedir(), ".config", "opencode", "opencode.json");
let config: Record<string, unknown> = {};
if (existsSync(file)) {
  const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid opencode config in ${file} - fix the JSON object before running setup`);
  }
  config = parsed as Record<string, unknown>;
}
const providers = (config.provider as Record<string, Record<string, unknown>> | undefined) ?? {};
const engine = engineFromOwnedBy(model.owned_by);
const providerKey = engine ? `arc-b60--${engine}` : "arc-b60";
const provider = providers[providerKey] ?? {};
// Only the served model is stored per provider: switching re-saves this GPU's map and drops what it no longer
// serves. The host serves one model at a time, so a block an earlier engine switch left behind (arc-b60--b70
// when the server now runs xenithium) is dead weight: drop every arc-b60 key except the one being written.
// Other providers (e.g. the other GPU's) pass through untouched.
const isArcB60Key = (key: string): boolean => key === "arc-b60" || key.startsWith("arc-b60--");
const liveProviders = Object.fromEntries(Object.entries(providers).filter(([key]) => !isArcB60Key(key) || key === providerKey));
const models = { [model.id]: { name: displayNameFromId(engine, model.id), limit: { context: contextWindow, output: Math.min(32768, Math.floor(contextWindow / 4)) } } };
// Make the served model the default, as pi does.
const next: Record<string, unknown> = {
  ...config,
  provider: { ...liveProviders, [providerKey]: { ...provider, npm: "@ai-sdk/openai-compatible", name: providerKey, options: { baseURL: baseUrl, apiKey }, models } },
  model: `${providerKey}/${model.id}`,
};
await mkdir(path.dirname(file), { recursive: true });
if (existsSync(file)) await copyFile(file, `${file}.previous`);
await writeFile(file, `${JSON.stringify(next, null, 2)}\n`);
console.log(`opencode: ${file}\nDefault model: ${providerKey}/${model.id}`);