import { expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const runSetup = async (home: string, extraArgs: string[]): Promise<{ exitCode: number; stderr: string }> => {
  const command = Bun.spawn([process.execPath, path.join(import.meta.dir, "playwright--setup.ts"), ...extraArgs], {
    env: { ...process.env, HOME: home, USERPROFILE: home, DISPLAY: "", WAYLAND_DISPLAY: "", BUN_CONFIG_NO_DOTENV: "1" },
    stdout: "ignore",
    stderr: "pipe",
  });
  const exitCode = await command.exited;
  return { exitCode, stderr: await new Response(command.stderr).text() };
};

// Pre-seed a Chromium cache entry so the test does not download a browser.
const seedBrowserCache = async (home: string): Promise<void> => {
  await mkdir(path.join(home, ".cache", "ms-playwright", "chromium-9999"), { recursive: true });
};

test("setup merges a headless Playwright entry and keeps other servers", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "playwright-setup-"));
  try {
    await seedBrowserCache(home);
    const dir = path.join(home, ".pi", "agent");
    await mkdir(dir, { recursive: true });
    await writeFile(path.join(dir, "mcp.json"), JSON.stringify({ mcpServers: { "ai-rules": { url: "http://mcp.test" } } }));
    const result = await runSetup(home, ["--headless"]);
    expect(result.exitCode).toBe(0);
    const config = JSON.parse(await readFile(path.join(dir, "mcp.json"), "utf8"));
    expect(config.mcpServers["ai-rules"]).toEqual({ url: "http://mcp.test" });
    expect(config.mcpServers.playwright).toMatchObject({
      command: "npx",
      exposure: "deferred",
      timeout: 120,
    });
    expect(config.mcpServers.playwright.args).toContain("--headless");
    expect(config.mcpServers.playwright.args).toContain(path.join(home, ".cache", "playwright-mcp", "profile"));
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("setup defaults to headed when a display is present", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "playwright-setup-"));
  try {
    await seedBrowserCache(home);
    const result = await runSetup(home, ["--headed"]);
    expect(result.exitCode).toBe(0);
    const config = JSON.parse(await readFile(path.join(home, ".pi", "agent", "mcp.json"), "utf8"));
    expect(config.mcpServers.playwright.args).not.toContain("--headless");
    expect(config.mcpServers.playwright.args).toContain("--browser");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

test("setup refuses --headless together with --headed", async (): Promise<void> => {
  const home = await mkdtemp(path.join(tmpdir(), "playwright-setup-"));
  try {
    const result = await runSetup(home, ["--headless", "--headed"]);
    expect(result.exitCode).not.toBe(0);
    expect(result.stderr).toContain("Pass only one of --headless or --headed");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});