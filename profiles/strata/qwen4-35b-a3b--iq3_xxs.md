# Strata · Qwen4-35B-A3B · IQ3_XXS (GSQ-RCO)

Wired, **untested** on this host (installed 2026-12-17, registry `qwen4-gsq:IQ3_XXS`).

## What is wired here

Presets `qwen4-gsq-strata:ctx32k` / `:ctx64k` / base (131,072), from the alesha-pro
fork pack (`alesha-pro/Qwen4-35B-A3B-GSQ-RCO-Uncensored-GGUF`, uncensored by default
through the pack's control vector). Engine floor 0.1.83 (`strata-q4-lite` component —
older engines refuse the pack's experts).

## Recommended params (upstream)

- 14.03 GB on GPU + 1.02 GB embedding kept in system RAM = 15.54 GB total — the best B60
  fit of the four Qwen4 packs; needs the separate n-gram shard file alongside the GGUF.
- `reasoning_effort` default `high` (`xhigh/high/low/off`); benchmarks at `xhigh`.
- Achieves ~100.2% of BF16 task average per the pack notes.

## Fit

This is the pack to measure first on this card: it fits with room for KV, unlike the
UD-Q4_K_XL bake.

Sources: [Strata INTEL_ARC](https://github.com/Niko1221/Strata/blob/main/docs/INTEL_ARC.md).