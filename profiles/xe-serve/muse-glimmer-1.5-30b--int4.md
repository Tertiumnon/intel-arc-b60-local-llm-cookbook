# xe-serve · Muse-Glimmer-1.5-30B · INT4 QAT

Measured on this host (Dec 21, 2026). Presets `muse-glimmer-xeserve:ctx32k` / `:ctx64k`
/ base (131,072). Weights `meta-models/Muse-Glimmer-1.5-30B-INT4` (W4A8 QAT, 13.38 GiB)
plus the DFlash-2 assistant drafter. Engine ≥ v0.17.0 (the Muse engine landed there).

## What is wired here

Switch with `bun run switch --preset=muse-glimmer-xeserve`. Wired 2026-12-20; the 32K
and 64K rungs are unmeasured, the base rung is measured.

## Recommended params (upstream)

- `--dflash <assistant> --dflash-k 11..15 --kv-quant int4 --max-seq 262144`. Rig advisor
  for 1× B60: fits (INT4 LLM 13.38 + vision 1.57 + assistant 1.44 GiB ≈ 16.4 GiB + int4
  KV); `XE_EMBED_HOST=1` frees 2.50 GiB. Use `--dflash-k 11` first on B60.
- Measured only on 1× B65 (123 GiB RAM) upstream: 32.5 serial / 54.0 K=11 / 66.9 K=15.
- Sampling `T=1.0, top_p=0.95, top_k=64`; `reasoning_effort` `off/low/medium/high/xhigh`;
  `--thinking-token-budget` caps runaway reasoning. `--vision` (1.57 GiB) or `--no-vision`
  for 1M context. The runner passes bare `--vision` (the 2026-12-29 vision-on default for every
  model); the measured rows below predate it and are text-only.

## Measured on this B60 (preset note, Dec 21 2026)

| Run | Decode tok/s | Notes |
|---|---:|---|
| at 131,072, DFlash-2 K=15, int4 KV | 87.44 | serial was 26.39 — dense 30B is bandwidth-bound; the drafter is the lever, not a quantization |

Sources: [SergiioB/xe-serve](https://github.com/SergiioB/xe-serve)
(`skills/xe-serve-rig-advisor/SKILL.md`).