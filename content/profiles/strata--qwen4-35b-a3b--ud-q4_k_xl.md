# Strata · Qwen4-35B-A3B · UD-Q4_K_XL

Measured on this host. `strata://qwen4:UD-Q4_K_XL`, registry `qwen4-35b:UD-Q4_K_XL`
(muse-glimmer bake, 19.61 GB, 4,042 experts).

## What is wired here

Presets `qwen4-strata` (65,536) and `qwen4-strata:ctx128k` (131,072). Sampling is baked
into the Strata config at install (`model--switch.ts`): `1.0 / 0.95 / 20,
repeat_penalty 1.05, repeat_last_n 256`, plus `reasoning_budget_tokens 4096`,
`reasoning_loop_recovery recover`.

## Recommended params (upstream)

- `Qwen4-35B-A3B-Balanced.strata` = 22.64 GB (fits 24 GB, tight on 22.71 GiB usable —
  prefer Compact 11.49 GB + PLE-Q4 11.52 GB). Sampling: thinking `1.0 / 0.95 / 20 /
  presence 0.0`, non-thinking `0.7 / 0.80 / 20 / 1.5`. Optional
  `Qwen4-35B-A3B-MTP.strata` (0.38 GB) draft.
- Upstream Strata Qwen4 numbers are M5 Max / B70, not B60.

## Measured on this B60 (content/results.md, Dec 14 2026)

| Run | Decode tok/s | Date |
|---|---:|---|
| `qwen4-strata:ctx128k` at 131,072 | 54.79 | 2026-12-14 |

The 54.79 folds engine + quant + runtime together; a clean engine comparison needs the
same quant on llama.cpp (63.02 tok/s, see the llama profile).

Sources: [Strata INTEL_ARC](https://github.com/Niko1221/Strata/blob/main/docs/INTEL_ARC.md).