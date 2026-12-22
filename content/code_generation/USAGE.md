# Code generation: usage

The experimental arc-llm-lab engine was removed from the server on 2026-12-14 together with its weights; its
measurements are history, and [INSTALL.md](./INSTALL.md) says what a reinstall would take.

## Choose a model

| Task | Model | Command |
|---|---|---|
| Interactive Pi coding (default) | Strata Flash-Next Coder IQ1_M, 131K | `bun run switch --service=strata --model=coder:IQ1_M` |
| Faster long-repository work | Strata Coder IQ1_M, 131K | `bun run switch --service=strata --model=coder:IQ1_M` |
| Full-expert Flash-Next | Strata Qwen IQ2_XS, 131K | `bun run switch --service=strata --model=qwen:IQ2_XS` |
| Qwen4 (new architecture) | Strata Qwen4-35B-A3B UD-Q4_K_XL, 64K | `bun run switch --service=strata --model=qwen4:UD-Q4_K_XL` |
| Qwen4 on llama.cpp SYCL | Qwen4-35B-A3B UD-IQ4_XS, 32K/64K/128K/256K | `bun run switch --preset=qwen4-35b:ctx64k` (the llama flags it needs are in `plans/` — untested here) |
| Backup | Signal + Terse-Coder Q4_K_M, 131K | `bun run switch --preset=terse` |

Qwen3.8-27B UD-Q4_K_M, Qwen3.8-pi and the DFlash2 Vulkan engine are no longer installed here. Earlier comparisons had
the SYCL configuration about twice as slow on short tasks and about five times slower on a 27K prompt, while the
experimental Vulkan build was faster on one matched 30K prefill check ([results.md](../results.md)) — none of those
numbers can be reproduced on this server any more. See [models.md](../models.md) for what is left.

## Switch

```bash
bun run switch:coding           # choose engine, model, then context (recommended and max are marked for the detected hardware)
bun run switch:list             # all llama presets and their test status
```

The context ladder is fixed to four sizes — 32,768, 65,536, 131,072 and 262,144 tokens — and every
coding service offers them. `bun run switch:list` shows which exact llama settings were tested.
Default contexts: 131,072 for both Flash-Next Strata models, Signal Terse Coder, Qwen3.8
UD-Q4_K_M and Xenithium Qwen4-35B-A3B int4; 65,536 for Qwen3.8 IQ3_M and UD-Q4_K_XL (Unsloth), Qwen3.6 27B, Swift 1.5, Dirk, Pi,
Arc-tuned, ThinkingCap and Qwen4 on Strata; 32,768 for the Qwen4 35B GGUF. Dirk and
ThinkingCap are untested at their 64K default. IQ2_XS has started at 131K and passed two ~27K-input
checks. Context includes input and output; the VS Code input limit reserves room for output and
headroom. Signal was slow on long prompts. Strata context variants use separate config and runner
files. Inkling cannot take 131,072 or 262,144: its 14.62 GiB of experts leave no room for the KV
cache on the 24 GB B60, so its menu stops at 65,536, which is untested (the last tested size was
the former 57,344). Everything else besides previously recorded settings and the 64K service checks
is untested on the B60 and may not fit in VRAM — 262,144 has never been run here. For coding
evaluation, use at least 65,536 allocated tokens.

After a switch the VS Code provider and `dist/pi.json` match the served model. Run `bun run pi` to
update Pi's model and default selection while preserving its thinking level and other settings.
Reload the VS Code model picker if it still shows the old one.

## Add a new coding model

1. Read its Hugging Face card, license and file list; do not guess file names.
2. Try it: `MODEL_CONTEXT_TOKENS=65536 bun run switch --service=llama --model=OWNER/REPO/FILE.gguf`.
3. Run `bun run test:model:speed` and `bun run test:model:quality`.
4. Add a preset to [model--switch.preset.yml](../../scripts/model--switch/model--switch.preset.yml), mark `"tested": true`
   only for the exact context you ran, and record the decision at the top of [recommendations.md](../recommendations.md).

## Tips

- Keep client input below the server context minus output and headroom (see [clients.md](../clients.md#input-and-output-limits)).
- Low reasoning passed everything higher levels passed in about a third of the time.
- Keep one request at a time on the server (`--parallel 1`).
- Remove unused model files with `bun run delete`.
