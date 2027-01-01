# Intel Arc B60 Clients Guide

## Overview
This guide covers connecting AI clients to the Intel Arc B60 inference server. The
selected service listens on port `8080`. Strata and llama.cpp use `/v1`;
OpenVINO Model Server uses `/v3`. The llama.cpp service is documented in the
[Intel SYCL setup guide](./setup.md).

## Connection Details
Set your server host and the SYCL API URL in local [.env](../.env) from
[.env.example](../.env.example). Use `AI_API_URL` and `AI_API_KEY` for API clients.

Load them into your shell with:
```bash
set -a; source .env; set +a
```

GUI clients need the values copied from `.env` into their settings.

## Supported Clients
This setup works with:
- **Roo Code**
- **VS Code Chat**
- **OpenAI SDK**
- **Open WebUI**

## VS Code AI Configuration

VS Code Chat (including agent mode) connects to the SYCL API as a **Custom Endpoint**.
The [model command](./setup.md)
updates the local endpoint automatically. Use the steps below for manual setup.

### Configure Custom Endpoint
1. In the Chat view open the model picker → **Manage Language Models** (gear icon), or
   run **Chat: Manage Language Models** from the Command Palette.
2. Select **Add Models** → **Custom Endpoint**. VS Code opens `chatLanguageModels.json`.
3. Add the provider below, or let `bun run switch` write it. The switch keeps one
   provider per service, named `arc-b60--llama`, `arc-b60--strata`, or
   `arc-b60--openvino`. The model shown in the picker carries the shared
   `{server}--{engine}--{author}--{model}--{quantization}` display name (e.g.
   `arc-b60--llama--unsloth--Qwen4-35B-A3B--UD-IQ4_XS`; the author segment is
   dropped when an engine reports no author). The `id` stays the server's own
   `/models` id, which a request must match exactly. Copy the model ID from
   `/v1/models` and set limits for the loaded server context.

```json
[
  {
    "name": "arc-b60--llama",
    "vendor": "customendpoint",
    "apiKey": "local",
    "apiType": "chat-completions",
    "models": [
      {
        "id": "/models/MODEL.gguf",
        "name": "arc-b60--llama--AUTHOR--MODEL--QUANT",
        "url": "http://<server-host>:8080/v1/chat/completions",
        "toolCalling": true,
        "vision": false,
        "streaming": true,
        "maxInputTokens": 45056,
        "maxOutputTokens": 8192
      }
    ]
  }
]
```

Replace `<server-host>` with `AI_SERVER_HOST` from `.env` and use its
`AI_API_KEY` value in the provider. The model ID must match `/v1/models`.

Notes:
- The current llama.cpp server does not require authentication; `local` is a
  placeholder for VS Code's API-key field.
- `vendor` must be **`customendpoint`**. With `vendor: openai`, VS Code ignores
  `maxInputTokens`/`maxOutputTokens` ([vscode#322216](https://github.com/microsoft/vscode/issues/322216)).
- The model `url` is the **full path** including `/v1/chat/completions`.
- The `id` must match the active server's `/models` response exactly. Set
  `toolCalling`, `vision`, and `thinking` to match capabilities you tested.
- Don't commit `chatLanguageModels.json` to a repository.

## Input and output limits

VS Code defines `contextWindow` as the total input plus output budget
([Custom Endpoint configuration](https://code.visualstudio.com/docs/agent-customization/language-models#custom-endpoint-configuration-reference)).
The input cap must include VS Code instructions, tool schemas, history, and repository
content. Thinking tokens count toward the output cap. Leave some space between the
sum of both caps and the server's context for chat-template tokens and counting
differences.

The example uses **45,056 input** and **8,192 output** tokens, which totals
53,248. It leaves 4,096 tokens of headroom if the server loads at 57,344
context. Use lower limits for a smaller context, or adjust them after a real
agent request succeeds. Thinking tokens count toward `maxOutputTokens`.

When switching models, check the live server context in `/v1/models` and
memory before advertising an untested profile.
If a reasoning answer is cut off, increase server context or lower input before
raising `maxOutputTokens`. With parallel requests, KV cache capacity is shared.

## OpenAI SDK
Load `AI_API_URL` and `AI_API_KEY` from `.env` as shown above.

```python
import os
from openai import OpenAI

client = OpenAI(
    base_url=os.environ["AI_API_URL"],
    api_key=os.environ["AI_API_KEY"],
)

response = client.chat.completions.create(
    model=os.environ["AI_MODEL_ID"],
    messages=[{"role": "user", "content": "Hello!"}],
    max_tokens=2048,
)
print(response.choices[0].message.content)
```

## Open WebUI
In Open WebUI settings, add a connection to the running SYCL API:
- **API URL**: `AI_API_URL` from `.env`
- **API Key**: `AI_API_KEY` from `.env`
- **Model**: the exact ID from `/v1/models`

## Pi and opencode coding agents

Two coding agents are wired through the repo instead of by hand:

- **Pi** - `bun run pi` (`scripts/pi--setup/`) writes `~/.pi/agent/models.json` and
  `settings.json`. The served model's entry is added or replaced under the
  `arc-b60--<engine>` provider (the bare `arc-b60` key when the server names no
  engine); the provider block is re-saved with only the served model - models an
  earlier run wrote and blocks an earlier engine switch left under another
  `arc-b60--*` key are dropped, one active model per host - while other providers
  (e.g. the other GPU's) pass through; a `.previous` backup is written each run. The entry carries the shared
  display name, `contextWindow` from the served model, a compat
  `thinkingTokenBudgetField` so llama.cpp caps reasoning, and - on arcis only - the
  `thinking_budget_tokens: 8192` loop cut. The thinking level is probed against the
  live server (`medium`, then `high`, then `low`).
- **opencode** - `bun run opencode` (`scripts/opencode--setup/`) writes
  `~/.config/opencode/opencode.json`: the same provider key and display name, an
  `@ai-sdk/openai-compatible` provider block, and the model's context/output limits.
  The provider block is re-saved the same way: only the served model stays, and
  blocks other engines left behind are dropped.

In both clients the `id` stays the server's `/models` id; a request must match it
exactly. Run a `bun run switch:*` command first so something is served.

## Playwright MCP (a real browser for the model)

Plain HTTP fetches get a bot challenge or empty HTML on JS-heavy sites, so Pi gets a
real browser instead: `@playwright/mcp`, a local stdio MCP server that drives Chromium
on the dev machine (the model stays on the B60 server).

```bash
bun run playwright          # then: pi, then /mcp to check the connection
bun run playwright -- --headless   # no display (SSH-only session)
```

`scripts/playwright--setup/` merges a `playwright` entry into `~/.pi/agent/mcp.json`
(other servers are kept; the old file becomes `mcp.json.previous`), installs
Playwright's Chromium when `~/.cache/ms-playwright` has none, and ends with
`pi mcp list`, which launches the server and lists its tools.

The browser is **headed** whenever a display is present — a headless fingerprint is
the first thing Cloudflare-style checks flag — and it uses a **persistent profile**
(`~/.cache/playwright-mcp/profile`, no `--isolated`), so cookies and a passed bot
challenge survive across Pi sessions. Exposure is `deferred`: the browser's ~25 tools
load through `tool_search` on demand instead of flooding a local model's context.
Tell the model to read the accessibility snapshot before acting, not screenshots:
`browser_snapshot` is the text the model navigates by. If a page shows a challenge,
wait and re-snapshot — the persistent profile usually clears it once.

## Testing the Configuration
1. Open a new file in VS Code
2. Pick your configured B60 model in the Chat model picker and send a prompt
3. Verify that the response comes from the llama.cpp server on port `8080`

## Troubleshooting
### Common Issues
- **HTTP 503 `Loading model` / VS Code says “Rate limit exceeded”**: llama.cpp is
  still loading the GGUF; this response is not a request quota. Check
  `curl -i "${AI_API_URL%/v1}/health"` and retry after it returns HTTP 200.
- **Connection refused**: Ensure `llama-cpp.service` is running and port `8080` is reachable.
- **Model not found**: Verify the model name matches exactly what's configured in your service
- **“Sorry, no response was returned” after a long wait**: inspect the server
  log for request errors and reduce `maxInputTokens` if prefill is taking too
  long. A successful direct API request does not verify VS Code's streaming path.
- **Network issues**: Confirm `AI_SERVER_HOST` in `.env` is correct for your setup

### Verification Steps
1. Test connectivity to your server:
   ```bash
   curl -H "Authorization: Bearer $AI_API_KEY" "$AI_API_URL"
   ```
2. Check if the model is available:
   ```bash
   curl -H "Authorization: Bearer $AI_API_KEY" "$AI_API_URL/models"
   ```
