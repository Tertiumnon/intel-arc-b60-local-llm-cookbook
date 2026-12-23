# Strata · Inkling-2-Mini · SQ-20

Wired, **untested** on this host (wired 2026-12-19, registry `inkling-2-mini:SQ-20`).

## What is wired here

Preset `inkling` (65,536 only — the 131K KV does not fit beside the 14.62 GiB of experts).
Sampling in the registry config: `1.0 / 0.95 / 20, repeat_penalty 1.05, repeat_last_n 256`.

## Recommended params (upstream)

- Made for a 24 GiB card (19.37 GB weights). Upstream measured only on **B70 32 GB,
  Windows 11**: `--max-context 131072`, `--draft dflash2`, all 3,072 experts in VRAM:
  1,812.5 tok/s prompt / 178.9 gen @4K, or `--turbo` 2,549.6 / 211.7.
- `reasoning_effort` default `high` (`none/minimal/low/medium/high/xhigh/max`);
  benchmarks at `xhigh`. Min effort does **not** disable reasoning (middle layers run 3×).
  Cap output tokens / agent turns (repetitive reasoning loops).
- On B60 expect RAM-mirror spill; `--draft dflash2` (or `STRATA_INK_DRAFTER=dflash2`).

## Fit

19.37 GB weights + KV at 131,072 exceeds 22.71 GiB; the 65,536 rung is the only one that
fits beside the expert pool.

Sources: [Strata INTEL_ARC](https://github.com/Niko1221/Strata/blob/main/docs/INTEL_ARC.md).