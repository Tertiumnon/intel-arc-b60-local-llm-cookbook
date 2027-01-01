#!/usr/bin/env bun
import { copyFile, mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";

/**
 * playwright--setup.ts
 * Give the B60 model a real browser through Pi's MCP support: @playwright/mcp runs as a
 * local stdio server next to Pi (the model itself stays on the B60 server), driving a
 * headed Chromium with a persistent profile. A real browser is what bot-protected and
 * JS-heavy sites need: plain HTTP clients get a challenge page or empty HTML instead.
 *
 * The browser is headed by default (a headless fingerprint is the first thing Cloudflare
 * and friends flag), and the profile is persistent (no --isolated), so cookies and a
 * cleared bot challenge survive across Pi sessions instead of re-challenging every launch.
 * Headed is used when a display is present (DISPLAY / WAYLAND_DISPLAY), headless otherwise;
 * --headless / --headed force one. The entry is merged into ~/.pi/agent/mcp.json, other
 * servers are kept, and the old file is kept as .previous, like `bun run pi`.
 *
 * Usage: bun run playwright            (then: pi, then /mcp to check the connection)
 *        bun run playwright -- --headless
 */

// The profile lives outside ~/.pi so a Pi settings reset does not wipe the cookies that
// bot checks already passed; the browser creates it if missing, but make it explicit.
const profileDir = path.join(homedir(), ".cache", "playwright-mcp", "profile");

// Headed unless told otherwise, or there is no display to show a window on.
const args = process.argv.slice(2);
if (args.includes("--headless") && args.includes("--headed")) {
  throw new Error("Pass only one of --headless or --headed");
}
const headless = args.includes("--headless") || (!args.includes("--headed") && !Bun.env.DISPLAY && !Bun.env.WAYLAND_DISPLAY);

// Playwright's own Chromium, not the system one: --browser chromium resolves to the
// ms-playwright cache, which `npx playwright install chromium` fills. A missing cache
// means a fresh machine, so install it before writing the entry.
const browserCache = path.join(homedir(), ".cache", "ms-playwright");
const hasChromium = async (): Promise<boolean> => {
  if (!existsSync(browserCache)) return false;
  return (await readdir(browserCache)).some((entry) => /^chromium-\d+$/.test(entry));
};
if (!await hasChromium()) {
  const install = Bun.spawn(["npx", "-y", "playwright", "install", "chromium"], { stdout: "inherit", stderr: "inherit" });
  if ((await install.exited) !== 0) {
    throw new Error("`npx -y playwright install chromium` failed - check the output above, then re-run bun run playwright");
  }
  if (!await hasChromium()) throw new Error(`No chromium-* directory under ${browserCache} after install - re-run bun run playwright`);
}

const entryArgs = [
  "-y", "@playwright/mcp@latest",
  "--browser", "chromium",
  "--user-data-dir", profileDir,
  "--timeout-action", "10000",
  "--timeout-navigation", "60000",
  ...(headless ? ["--headless"] : []),
];

const file = path.join(homedir(), ".pi", "agent", "mcp.json");
await mkdir(path.dirname(file), { recursive: true });
await mkdir(profileDir, { recursive: true });
let config: Record<string, unknown> = { mcpServers: {} };
if (existsSync(file)) {
  const parsed: unknown = JSON.parse(await readFile(file, "utf8"));
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Invalid Pi MCP config in ${file} - fix the JSON object before running setup`);
  }
  config = parsed as Record<string, unknown>;
}
const servers = (config.mcpServers ?? {}) as Record<string, unknown>;
if (typeof servers !== "object" || Array.isArray(servers)) {
  throw new Error(`Invalid mcpServers in ${file} - fix the JSON object before running setup`);
}
config.mcpServers = {
  ...servers,
  playwright: {
    command: "npx",
    args: entryArgs,
    // deferred: a browser has ~25 tools and snapshot trees; load them on demand via
    // tool_search instead of declaring every one to the local model on every prompt.
    exposure: "deferred",
    timeout: 120,
    description: "Real Chromium browser (Playwright MCP) with a persistent profile. Use for JS-heavy or bot-protected sites where an HTTP fetch returns a challenge or empty HTML; navigate, then read the accessibility snapshot before acting.",
  },
};
if (existsSync(file)) await copyFile(file, `${file}.previous`);
await writeFile(file, `${JSON.stringify(config, null, 2)}\n`);

// Prove it connects, not just that the JSON parses: `pi mcp list` launches the server
// and reports its tools. Falls back to pi-bolt when `pi` is not on PATH.
const runPi = async (binary: string): Promise<{ exitCode: number; stdout: string; stderr: string } | null> => {
  try {
    const proc = Bun.spawn([binary, "mcp", "list"], { stdout: "pipe", stderr: "pipe" });
    const exitCode = await proc.exited;
    return { exitCode, stdout: await new Response(proc.stdout).text(), stderr: await new Response(proc.stderr).text() };
  } catch {
    return null; // binary not on PATH
  }
};
const list = (await runPi("pi")) ?? (await runPi("pi-bolt"));
if (!list) throw new Error(`Playwright entry written to ${file} but neither \`pi\` nor \`pi-bolt\` is on PATH - run \`pi mcp list\` by hand`);
if (list.exitCode !== 0) {
  throw new Error(`Playwright entry written to ${file} but \`pi mcp list\` failed:\n${list.stdout.trim()}\n${list.stderr.trim()}`);
}
const listOutput = list.stdout.trim();
console.log(`Playwright MCP: ${file}\n${headless ? "Headless" : "Headed"} Chromium, profile ${profileDir}\n${listOutput}`);