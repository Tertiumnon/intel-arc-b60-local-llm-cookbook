# Strata · Qwen3.8-Flash-Next-397B · IQ2_XS (GSQ-RCO)

Measured on this host (Nov 18, 2026). `strata://qwen:IQ2_XS`, registry entry
`qwen3.8-flash-next:qwen:IQ2_XS` (full-expert bake).

## What is wired here

Switched via the registry (`switch --service=strata --model=qwen:IQ2_XS`); contexts
65,536 / 131,072. Sampling is baked into the Strata config at install (`model--switch.ts`):
`1.0 / 0.95 / 20, repeat_penalty 1.05, repeat_last_n 256`, plus `reasoning_budget_tokens
4096`, `reasoning_loop_recovery recover`.

## Recommended params (upstream)

Same Strata B60 baseline as the Coder IQ1_M profile (PCI `8086:e211`, `bmg-g21`, RAM
mirroring of the expert pool, `--stream-experts`, `SYCL_CACHE_PERSISTENT=0`). Base-card
sampling: thinking `1.0 / 0.95 / 20`.

## Measured on this B60 (content/results.md, Nov 18 2026)

| Run | Decode tok/s | Quality | Date |
|---|---:|---|---|
| full-expert IQ2_XS at 131,072 | 50.7 | 9/10 basic (parse-query/deep-clone flagged repetition) | 2026-11-18 |

## Fit

The full-expert bake is heavier than the Coder pack; 131,072 started once, so the rung is
wired and measured, but the repetition flags mean the quality run needs a longer cap.

Sources: [Strata INTEL_ARC](https://github.com/Niko1221/Strata/blob/main/docs/INTEL_ARC.md).