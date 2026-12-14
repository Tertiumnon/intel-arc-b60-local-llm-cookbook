# Code generation: install

Coding assistant for VS Code, the Pi agent and other OpenAI-compatible clients. Default model:
**Strata Flash-Next Coder IQ1_M** at 131K context. Evidence and limitations:
[recommendations.md](../recommendations.md).

## 1. Base setup

Do [text_generation/INSTALL.md](../text_generation/INSTALL.md) first: server, `.env`, SSH alias and the
root helper. Strata needs `strata.service` as well:

```bash
scp server/etc/systemd/system/strata.service ai-b60:/tmp/strata.service
ssh -t ai-b60 'sudo install -m 644 /tmp/strata.service /etc/systemd/system/strata.service && sudo systemctl daemon-reload'
```

## 2. Install the model

```bash
bun run switch --service=strata --model=coder:IQ1_M
bun run pi
```

The first Strata switch clones and builds [Strata](https://github.com/Niko1221/Strata) in `/models/Strata` and writes its config.

## 3. Options after install

Strata config is `/models/Strata/strata-coder-iq1_m.json` (backups `*.before-*`). The switch sets:

| Setting | Value |
|---|---|
| Sampling | temperature 1.0, top_p 0.95, top_k 20, repeat_penalty 1.05 |
| Reasoning | `reasoning_effort` low; budget 4,096 tokens; loop recovery on |
| VS Code limits | 110,000 input, 8,192 output |

A request's own values override these defaults. Avoid `high` on long prompts.

## 4. Connect a client

- **VS Code Chat:** the switch writes the `Arc B60 (strata)` provider; manual steps are in [clients.md](../clients.md).
- **Pi agent:** `bun run pi`, then `pi`. Repeat setup after switching the served model.
- **Pi on the AI server:** the `ai` user's Pi profile points to Strata Flash-Next Coder IQ1_M. Its model ID and context are a snapshot; update `~/.pi/agent/models.json` and `settings.json` after changing the served model.
- **Other:** `AI_API_URL` and `AI_API_KEY` from `.env`.

Next: [TEST.md](./TEST.md), [USAGE.md](./USAGE.md).

## Xenithium (experimental, not installed)

The switch and the `switch:coding` menu already offer Xenithium Qwen3.8-27B W4A16, but no engine, checkpoint or
measurement exists on this server yet, so every context it offers is untested. Install steps and caveats are in
[setup.md](../setup.md#8-xenithium-experimental).

## Removed: the experimental arc-llm-lab setup (2026-12-14)

The patched Vulkan engine, `arc-llm-lab.service` and both GGUF files (`unsloth/Qwen3.8-27B-GGUF` UD-Q4_K_M and
`incoai/Qwen3.8-27B-DFlash2-GGUF`) were deleted from the server on 2026-12-14, together with the Dockerfile, the unit
under `server/etc/systemd/system/`, and the helper's `arc-lab` service key. Its measurements stay in
[results.md](../results.md) as history; they cannot be reproduced here any more.

To put it back: rebuild the image from the pinned [arc-llm-lab](https://github.com/edagher92-coder/arc-llm-lab)
patches on llama.cpp b11524 (`-DGGML_VULKAN=ON`, `-DLLAMA_BUILD_NUMBER=11524`), place both GGUFs in `/models/gguf` as
`unsloth__Qwen3.8-27B-UD-Q4_K_M.gguf` and `incoai__Qwen3.8-27B-DFlash2-Q4_K_M.gguf`, reinstall the unit to
`/etc/systemd/system/`, add the service back to the helper's `SERVICES` map, run `sudo systemctl daemon-reload`, and
re-add the menu entry in `scripts/model--switch/model--switch.coding.ts`. None of that is measured on this box any
more, so treat a reinstall as untested. Leftover server state: the Docker image `arc-llm-lab-experiment:local`
(2.3 GB) and `/models/arc-llm-lab-experiment` (708 MB).
