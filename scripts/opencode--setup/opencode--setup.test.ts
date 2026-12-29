import { expect, test } from "bun:test";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

test("setup selects the served model with the shared display name and keeps other providers", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "opencode-setup-"));
  try {
    const dir = path.join(home, ".config", "opencode");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "opencode.json"), JSON.stringify({ provider: { other: { npm: "@ai-sdk/anthropic", models: { "other-model": {} } }, "arc-b60--llama": { npm: "@ai-sdk/openai-compatible", models: { "old-model": {} } } } }));
    const mock = path.join(home, "fetch.js");
    await writeFile(mock, 'globalThis.fetch = async () => new Response(JSON.stringify({data:[{id:"/models/unsloth__Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf",meta:{n_ctx:131072},owned_by:"llama.cpp"}]}));');
    const command = Bun.spawn([process.execPath, "--preload", mock, path.join(import.meta.dir, "opencode--setup.ts")], {
      env: { ...process.env, HOME: home, USERPROFILE: home, AI_API_URL: "http://test.invalid/v1", AI_API_KEY: "test", BUN_CONFIG_NO_DOTENV: "1" },
      stdout: "ignore",
      stderr: "pipe",
    });
    expect(await command.exited).toBe(0);
    const config = JSON.parse(await readFile(path.join(dir, "opencode.json"), "utf8"));
    expect(config.model).toBe("arc-b60--llama//models/unsloth__Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf");
    expect(config.provider["arc-b60--llama"].models["/models/unsloth__Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"]).toMatchObject({
      name: "arc-b60--llama--unsloth--Qwen4-35B-A3B--UD-IQ4_XS",
      limit: { context: 131072, output: 32768 },
    });
    expect(config.provider.other).toEqual({ npm: "@ai-sdk/anthropic", models: { "other-model": {} } });
    // One active model per GPU: the provider's map is re-saved with only the served model.
    expect(Object.keys(config.provider["arc-b60--llama"].models)).toEqual(["/models/unsloth__Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf"]);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("setup drops a provider block an earlier engine switch left behind", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "opencode-setup-"));
  try {
    const dir = path.join(home, ".config", "opencode");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "opencode.json"), JSON.stringify({ provider: { other: { npm: "@ai-sdk/anthropic", models: { "other-model": {} } }, "arc-b60--llama": { npm: "@ai-sdk/openai-compatible", models: { "old-model": {} } } } }));
    const mock = path.join(home, "fetch.js");
    await writeFile(mock, 'globalThis.fetch = async () => new Response(JSON.stringify({data:[{id:"muse-glimmer",owned_by:"xenithium",max_model_len:131072}]}));');
    const command = Bun.spawn([process.execPath, "--preload", mock, path.join(import.meta.dir, "opencode--setup.ts")], {
      env: { ...process.env, HOME: home, USERPROFILE: home, AI_API_URL: "http://test.invalid/v1", AI_API_KEY: "test", BUN_CONFIG_NO_DOTENV: "1" },
      stdout: "ignore", stderr: "pipe",
    });
    expect(await command.exited).toBe(0);
    const config = JSON.parse(await readFile(path.join(dir, "opencode.json"), "utf8"));
    expect(Object.keys(config.provider)).toEqual(["other", "arc-b60--xenithium"]);
    expect(config.model).toBe("arc-b60--xenithium/muse-glimmer");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});