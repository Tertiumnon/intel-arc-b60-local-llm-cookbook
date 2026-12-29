import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("setup selects the served model and preserves existing Pi settings", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "pi-setup-"));
  try {
    const agent = path.join(home, ".pi", "agent");
    await mkdir(agent, { recursive: true });
    await writeFile(path.join(agent, "settings.json"), JSON.stringify({ defaultThinkingLevel: "medium", defaultModel: "old" }));
    const mock = path.join(home, "fetch.js");
    await writeFile(mock, 'globalThis.fetch = async () => new Response(JSON.stringify({data:[{id:"current-model",meta:{n_ctx:131072}}]}));');
    const command = Bun.spawn([process.execPath, "--preload", mock, path.join(import.meta.dir, "pi--setup.ts")], {
      env: { ...process.env, HOME: home, USERPROFILE: home, AI_API_URL: "http://test.invalid/v1", AI_API_KEY: "test", BUN_CONFIG_NO_DOTENV: "1" },
      stdout: "ignore",
      stderr: "pipe",
    });
    expect(await command.exited).toBe(0);
    const settings = JSON.parse(await readFile(path.join(agent, "settings.json"), "utf8"));
    const config = JSON.parse(await readFile(path.join(agent, "models.json"), "utf8"));
    expect(settings).toMatchObject({ defaultModel: "current-model", defaultProvider: "arc-b60", defaultThinkingLevel: "medium" });
    expect(config.providers["arc-b60"].models[0]).toMatchObject({ id: "current-model", contextWindow: 131072, maxTokens: 32768, compat: { thinkingTokenBudgetField: "thinking_budget_tokens" } });
    expect(JSON.parse(await readFile(path.join(agent, "settings.json.previous"), "utf8")).defaultModel).toBe("old");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("setup re-saves only the served model for its provider and keeps other providers", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "pi-setup-"));
  try {
    const agent = path.join(home, ".pi", "agent");
    await mkdir(agent, { recursive: true });
    await writeFile(path.join(agent, "models.json"), JSON.stringify({
      $schema: "https://pi.dev/schemas/models.schema.json",
      providers: {
        other: { baseUrl: "http://other.invalid/v1", apiKey: "other-key", models: [{ id: "other-model" }] },
        "arc-b60": { baseUrl: "http://old.invalid/v1", apiKey: "old-key", models: [{ id: "first-model", contextWindow: 65536 }] },
      },
    }));
    const run = async (mockBody: string): Promise<number> => {
      const mock = path.join(home, `fetch-${mockBody.length}.js`);
      await writeFile(mock, `globalThis.fetch = async () => new Response(JSON.stringify(${JSON.stringify({ data: [JSON.parse(mockBody)] })}));`);
      const command = Bun.spawn([process.execPath, "--preload", mock, path.join(import.meta.dir, "pi--setup.ts")], {
        env: { ...process.env, HOME: home, USERPROFILE: home, AI_API_URL: "http://test.invalid/v1", AI_API_KEY: "test", BUN_CONFIG_NO_DOTENV: "1" },
        stdout: "ignore", stderr: "pipe",
      });
      return command.exited;
    };
    expect(await run(JSON.stringify({ id: "first-model", meta: { n_ctx: 65536 } }))).toBe(0);
    expect(await run(JSON.stringify({ id: "second-model", meta: { n_ctx: 131072 } }))).toBe(0);
    // Re-running for first-model at a new context updates its entry in place, no duplicate.
    expect(await run(JSON.stringify({ id: "first-model", meta: { n_ctx: 262144 } }))).toBe(0);
    const config = JSON.parse(await readFile(path.join(agent, "models.json"), "utf8"));
    expect(config.providers.other).toEqual({ baseUrl: "http://other.invalid/v1", apiKey: "other-key", models: [{ id: "other-model" }] });
    expect(config.providers["arc-b60"].baseUrl).toBe("http://test.invalid/v1");
    expect(config.providers["arc-b60"].models.map((m: { id: string }) => m.id)).toEqual(["first-model"]);
    expect(config.providers["arc-b60"].models[0]).toMatchObject({ id: "first-model", contextWindow: 262144, maxTokens: 32768 });
    const settings = JSON.parse(await readFile(path.join(agent, "settings.json"), "utf8"));
    expect(settings).toEqual({ defaultProvider: "arc-b60", defaultModel: "first-model", modelThinkingLevels: { "arc-b60/first-model": "high" } });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("setup drops provider blocks and thinking levels an earlier engine switch left behind", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "pi-setup-"));
  try {
    const agent = path.join(home, ".pi", "agent");
    await mkdir(agent, { recursive: true });
    await writeFile(path.join(agent, "models.json"), JSON.stringify({
      $schema: "https://pi.dev/schemas/models.schema.json",
      providers: {
        other: { baseUrl: "http://other.invalid/v1", apiKey: "other-key", models: [{ id: "other-model" }] },
        "arc-b60": { baseUrl: "http://old.invalid/v1", apiKey: "old-key", models: [{ id: "first-model" }] },
        "arc-b60--xenithium": { baseUrl: "http://old.invalid/v1", apiKey: "old-key", models: [{ id: "xenithium-model" }] },
      },
    }));
    await writeFile(path.join(agent, "settings.json"), JSON.stringify({
      modelThinkingLevels: { "arc-b60--xenithium/xenithium-model": "high", "other/other-model": "medium" },
    }));
    const mock = path.join(home, "fetch.js");
    await writeFile(mock, 'globalThis.fetch = async () => new Response(JSON.stringify({data:[{id:"bline-model",owned_by:"b-line",max_model_len:131072}]}));');
    const command = Bun.spawn([process.execPath, "--preload", mock, path.join(import.meta.dir, "pi--setup.ts")], {
      env: { ...process.env, HOME: home, USERPROFILE: home, AI_API_URL: "http://test.invalid/v1", AI_API_KEY: "test", BUN_CONFIG_NO_DOTENV: "1" },
      stdout: "ignore", stderr: "pipe",
    });
    expect(await command.exited).toBe(0);
    const config = JSON.parse(await readFile(path.join(agent, "models.json"), "utf8"));
    // One model is active per GPU host: only the served engine's block stays, other providers pass through.
    expect(Object.keys(config.providers)).toEqual(["other", "arc-b60--b-line"]);
    const settings = JSON.parse(await readFile(path.join(agent, "settings.json"), "utf8"));
    expect(settings).toMatchObject({ defaultProvider: "arc-b60--b-line", defaultModel: "bline-model" });
    expect(settings.modelThinkingLevels).toEqual({ "other/other-model": "medium", "arc-b60--b-line/bline-model": "high" });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("setup reads the context of a server that reports max_model_len instead of meta.n_ctx", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "pi-setup-"));
  try {
    const agent = path.join(home, ".pi", "agent");
    await mkdir(agent, { recursive: true });
    const mock = path.join(home, "fetch.js");
    await writeFile(mock, 'globalThis.fetch = async () => new Response(JSON.stringify({data:[{id:"xenithium-model",owned_by:"xenithium",max_model_len:49152}]}));');
    const command = Bun.spawn([process.execPath, "--preload", mock, path.join(import.meta.dir, "pi--setup.ts")], {
      env: { ...process.env, HOME: home, USERPROFILE: home, AI_API_URL: "http://test.invalid/v1", AI_API_KEY: "test", BUN_CONFIG_NO_DOTENV: "1" },
      stdout: "ignore",
      stderr: "pipe",
    });
    expect(await command.exited).toBe(0);
    const config = JSON.parse(await readFile(path.join(agent, "models.json"), "utf8"));
    // owned_by names the engine, so the entry gets the shared {server}--{engine}--... display name and provider.
    expect(config.providers["arc-b60--xenithium"].models[0]).toMatchObject({ id: "xenithium-model", name: "arc-b60--xenithium--xenithium-model", contextWindow: 49152, maxTokens: 12288 });
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});
