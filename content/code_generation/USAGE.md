# Code generation: usage

The experimental arc-llm-lab engine was removed from the server on 2026-12-14 together with its weights; its
measurements below are history, and [INSTALL.md](./INSTALL.md) says how it would come back.

## Choose a model

| Task | Model | Command |
|---|---|---|
| Kyra and interactive Pi coding (default) | Strata Flash-Next Coder IQ1_M, 131K | `bun run switch --service=strata --model=coder:IQ1_M` |
| Faster long-repository work | Strata Coder IQ1_M, 131K | `bun run switch --service=strata --model=coder:IQ1_M` |
| Full-expert Flash-Next | Strata Qwen IQ2_XS, 131K | `bun run switch --service=strata --model=qwen:IQ2_XS` |
| Qwen4 (new architecture) | Strata Qwen4-35B-A3B UD-Q4_K_XL, 64K | `bun run switch --service=strata --model=qwen4:UD-Q4_K_XL` |
| Qwen4 on llama.cpp SYCL | Qwen4-35B-A3B UD-IQ4_XS, 32K/64K/128K | `bun run switch --preset=qwen4-35b:ctx64k` (flags in [plans](../../plans) — untested here) |
| Hard algorithmic task | Strata Qwen4-35B-A3B, 49K | `bun run switch --preset=qwen4-strata:ctx49k` |
| Backup | Signal + Terse-Coder Q4_K_M, 131K | `bun run switch --preset=terse` |

Qwen3.8-27B UD-Q4_K_M and the DFlash2 Vulkan engine are no longer installed here. Earlier comparisons had the SYCL
configuration about twice as slow on short tasks and about five times slower on a 27K prompt, while the experimental
Vulkan build was faster on one matched 30K prefill check ([results.md](../results.md)) — neither number can be
reproduced on this server any more. See [models.md](../models.md) for what is left.

## Switch

```bash
bun run switch:coding           # choose engine, model, then context (recommended and max are marked for the detected hardware)
bun run switch:list             # all llama presets and their test status
```

Only the models still on the server have presets since the 2026-12-14 cleanup: Signal +
Terse-Coder, Qwen4-35B-A3B (llama UD-IQ4_XS and Strata UD-Q4_K_XL), Qwen3.8 UD-Q4_K_M and the TTS model.
The default contexts are 131,072 tokens for both Flash-Next Strata models, Signal and Qwen3.8 UD-Q4_K_M; 65,536 for
Qwen4; and 32,768/65,536/131,072 for the llama Qwen4 preset. `bun run switch:list` shows which exact llama
settings were tested. IQ2_XS has
started at 131K and passed two ~27K-input checks. Context includes input and output;
the VS Code input limit reserves room for output and headroom. Signal was slow on long prompts.
The menu offers 32,768, 49,152, 57,344, and 65,536 tokens, plus the existing default where different. Strata context variants use separate config and runner files. Inkling tops out at 57,344: its 14.62 GiB of experts leave no room for the 131K KV cache on the 24 GB B60, and the engine exits before it is ready, so the menu does not offer more. Except for previously recorded settings and the 49K service checks, context variants are untested on the B60 and may not fit in VRAM. For coding evaluation, use at least 49K allocated context.

After a switch the VS Code provider and `data/pi.json` match the served model. Run `bun run pi` to
update Pi's model and default selection while preserving its thinking level and other settings.
Reload the VS Code model picker if it still shows the old one.

## Add a new coding model

1. Read its Hugging Face card, license and file list; do not guess file names.
2. Try it: `MODEL_CONTEXT_TOKENS=49152 bun run switch --service=llama --model=OWNER/REPO/FILE.gguf`.
3. Run `bun run test:model:speed` and `bun run test:model:quality`.
4. Add a preset to [presets.json](../../scripts/model--switch/presets.json), mark `"tested": true`
   only for the exact context you ran, and record the decision at the top of [recommendations.md](../recommendations.md).

## Tips

- Keep client input below the server context minus output and headroom (see [clients.md](../clients.md#input-and-output-limits)).
- Low reasoning passed everything higher levels passed in about a third of the time.
- Keep one request at a time on the server (`--parallel 1`).
- Remove unused model files with `bun run delete`.
