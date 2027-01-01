# Browser for Pi: Playwright MCP

Pi gets a real Chromium browser through `@playwright/mcp`, a local stdio MCP
server on the dev machine. The model stays on the B60 server (port `8080`);
only the browser runs locally. A real browser is what JS-heavy and
bot-protected sites need: a plain HTTP fetch gets a challenge page or empty
HTML instead.

## Setup

```bash
bun run playwright              # headed when a display is present
bun run playwright -- --headless   # no display (SSH-only session)
bun run playwright -- --headed     # force a window even without $DISPLAY
```

`scripts/playwright--setup/playwright--setup.ts` does three things:

1. Installs Playwright's Chromium (`npx -y playwright install chromium`) when
   `~/.cache/ms-playwright` has no `chromium-*` directory.
2. Merges a `playwright` entry into `~/.pi/agent/mcp.json`. Other servers are
   kept, and the previous file is preserved as `mcp.json.previous`.
3. Verifies the connection with `pi mcp list` (falls back to `pi-bolt`), which
   launches the server and lists its tools. If neither binary is on `PATH`,
   the entry is still written and the script tells you to run `pi mcp list`
   by hand.

Then start Pi and check the connection with `/mcp`.

## How it is configured

The merged entry runs:

```json
{
  "command": "npx",
  "args": ["-y", "@playwright/mcp@latest", "--browser", "chromium",
           "--user-data-dir", "~/.cache/playwright-mcp/profile",
           "--timeout-action", "10000", "--timeout-navigation", "60000"]
}
```

plus `--headless` only when headless was requested or no display was found.
Two choices matter:

- **Headed by default.** A headless fingerprint is the first thing
  Cloudflare-style checks flag, so the browser opens a visible window whenever
  `DISPLAY` or `WAYLAND_DISPLAY` is set. Pass `-- --headless` (or `-- --headed`)
  to force one; passing both is an error.
- **Persistent profile, not `--isolated`.** The profile lives at
  `~/.cache/playwright-mcp/profile`, outside `~/.pi`, so cookies and a passed
  bot challenge survive across Pi sessions instead of re-challenging every
  launch. To start over, delete that directory.

The entry's `exposure` is `deferred` with a 120-second timeout: the browser's
~25 tools load through `tool_search` on demand instead of flooding a local
model's context on every prompt.

## Using it

Tell the model to navigate, then read the accessibility snapshot before acting
— `browser_snapshot` is the text the model navigates by, not a screenshot:

> Use the Playwright browser. Open `<url>`, read the snapshot, and only then
> click or type. If the page shows a bot challenge, wait and re-snapshot; the
> persistent profile usually clears it once.

In Pi, the tools appear under `mcp__playwright` (e.g. `browser_navigate`,
`browser_snapshot`, `browser_click`, `browser_type`). Prefer the snapshot over
screenshots for anything the model has to decide from.

## Troubleshooting

- **`pi mcp list` shows no `playwright` server** — re-run `bun run playwright`
  and read its output; it fails fast if the Chromium install or the config
  merge failed.
- **Challenge page on every launch** — you may be running headless. Re-run
  `bun run playwright -- --headed` from a terminal with a display, or delete
  `~/.cache/playwright-mcp/profile` so a fresh session can pass the check once.
- **Tools not found by the model** — the entry is `deferred`: the model must
  load them first via `tool_search` (query `browser`). Check with `/mcp` in Pi.
- **Stale entry after editing `mcp.json` by hand** — the previous file is at
  `~/.pi/agent/mcp.json.previous`; re-running the setup re-merges from the
  current file and keeps the other servers.

See also: [content/clients.md](../content/clients.md) (Playwright section) and
[scripts/playwright--setup/playwright--setup.ts](../scripts/playwright--setup/playwright--setup.ts).