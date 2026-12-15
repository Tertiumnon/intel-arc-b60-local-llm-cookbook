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

## xe-serve (installed 2026-12-14, measured once)

A second engine is installed beside llama.cpp and Strata: [xe-serve](https://github.com/SergiioB/xe-serve) (Apache-2.0,
C++20 on Level Zero, no Docker, no oneAPI) serving Qwen4-35B-A3B from EXL3 3.65 bpw. It served its first request on
2026-12-15 at 65,536 context: **88.4 tok/s** decode, TTFT 57 ms, 3 measured completions, reasoning left on. That number
is not comparable with the llama.cpp Qwen4 rows (different engine, different quant, reasoning on, one rung lower) and
its quality is unmeasured; the 131,072 rung has not been served yet. See
[results.md](../results.md#xe-serve-qwen4-35b-exl3-at-64k-december-15-2026).

What is on the server:

| Path | What |
|---|---|
| `/models/xe-serve/source` | the checkout (`v0.15.0-rc.4`), built with `./install.sh --install-bin`; 0-spill AOT kernels for `bmg_g21` |
| `~/.local/bin/xe-serve` | symlink to the build |
| `/models/xe-serve/models/Qwen4-35B-A3B-exl3-3.65` | `turboderp/Qwen4-35B-A3B-exl3` revision `3.65bpw_h5_ng8`, 15.33 GiB |
| `/models/xe-serve/ple/ngram_lm4_row128.bin` | `SergiioB/Qwen4-35B-A3B-PLE` prompt-lookup table (LM4 variant: for hosts with ~16 GB RAM, this box has 30) |
| `/models/xe-serve/run-qwen4-35b-exl3-3.65.sh` | runner the helper points `xe-serve.service` at |
| `/etc/systemd/system/xe-serve.service` | unit baseline, installed **disabled**; the helper rewrites its `ExecStart` |

`xe-serve inspect <dir>` reads the checkpoint without touching the GPU and prints its tier plus a per-card VRAM
estimate (EXL3-3.65: 16.67 GiB of tensors, fits a 24 GB card at 128K by its own estimate). Its `--verify-sha256` needs
a `tensor_sha256_manifest.json`, which plain EXL3 repos do not ship, so it cannot be used on this checkpoint.

To reinstall on another box: build as above, download both checkpoints, write the runner (it must `export` literal
`XES_MODEL`, `XES_SERVED_NAME`, `XES_CONTEXT` and `XES_MAX_CONTEXT` — the helper reads those), then
`sudo install -o root -g root -m 644 /tmp/xe-serve.service /etc/systemd/system/xe-serve.service && sudo systemctl
daemon-reload`, and `bun run install:server -- --apply` for the helper.

Switch to it, and straight back to llama.cpp, with:

```bash
bun run switch --preset=qwen4-xeserve              # 131,072; the runner refuses more (XES_MAX_CONTEXT)
bun run switch --preset=qwen4-35b                 # back to llama.cpp UD-IQ4_XS
```

The runner deliberately carries one engine, one quant, int8 KV, one slot and no drafter, so a first measurement is
comparable with the llama.cpp Qwen4 rows. Upstream's own B60 recipe adds `--mtp-weights`, `--mtp-k 3` and
`--prefill-layer-slice 2`; add those one at a time afterwards. Measuring it takes the GPU away from llama.cpp, so it is
a manual switch. `xeserve-qwen4-exl3` in
[matrix.json](../../scripts/benchmark--suite/matrix.json) measures it the way `qwen4-baseline` was measured — 131,072,
reasoning off, version 3 basic pass — so the re-measurement is one command instead of a hand-typed sequence:

```bash
bun run suite:dry              # prints the plan, touches nothing
bun run suite                  # switches and measures every matrix entry
```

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
