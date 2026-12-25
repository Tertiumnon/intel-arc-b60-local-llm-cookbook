# Xenithium · Muse-Glimmer-1.5-30B · GPTQ-Int4-G128

Measured on this host (Dec 22, 2026). Runner tag `muse-glimmer-30b-gptq-int4`
(`run-muse-glimmer-30b-gptq-int4.sh`), PR #96 branch (`muse-glimmer-1.5-30b`, `e3045f1`),
`xenithium:beta` image, Docker. Weights `muni501/Muse-Glimmer-1.5-30B-GPTQ-Int4-G128`
(20.8 GiB) plus the official DFlash-2 assistant as drafter.

## What is wired here

No presets (free-form runner tag, as above). One card (`XEN_TP=1`), **vision off**,
8 slots, auto KV pool, prefix cache, int4 drafter. Ladder caps at 131,072: the recipe's
4.45 GiB tower reservation leaves room for only 10,432 tokens with vision on, below the
helper's lowest rung, so vision is the term that made the first switch refuse.

## Recommended params (upstream)

- PR #96 (unmerged, validated on **2× B70**, TP2, 8 slots, 2M-token KV pool):
  `XEN_SLOTS=8, XEN_KV_POOL_TOKENS=auto, XEN_VISION=1, XEN_DRAFTER=1,
  XEN_DRAFTER_INT4=1, XEN_PREFILL_CHUNK=4096, XEN_PREFILL_GEMM=onednn-all,
  XEN_PREFILL_GEMM_ROWS=256, XEN_SEG_ROWS=16, XEN_DRAFT_DEPTHS=15,15,9,7,3,3,3,3`.
  Decode 269 tok/s, prefill 5,462/5,172/4,785 tok/s at 2K/8K/32K. Single card needs
  `XEN_TP=1` and a smaller context/pool.
- Sampling (upstream, from the checkpoint's `generation_config.json`): `temperature 1.0, top_p 0.95, top_k 64`,
  no `min_p` or repetition penalty. The quality harness applies exactly these for `muse-glimmer`
  (`model--quality.constants.ts` `modelSampling`).
- `reasoning_effort` accepts `low|medium|high|xhigh` only (Jinja strengths 8/32/256/512); `off` is rejected
  (HTTP 400). Muse's Jinja default is `xhigh`, and it thinks in `to=self` blocks. Verified on the live B60
  2026-12-25: `low`, `medium`, `high` and `xhigh` all finished `stop` at the upstream sampling.

## Measured on this B60 (content/results.md, Dec 22 2026)

| Run | Prefill tok/s | Quality | Notes |
|---|---:|---|---|
| at 131,072 | 1,949.3 | 9/9 | decode measurement broken by the tool (see below) |

The speed run is **not a usable decode measurement**: the tool asks for no reasoning
effort, Muse applies its `xhigh` default, the 256-token cap is consumed by thinking,
and `content`/`reasoning` come back empty — the recorded 256,000 tok/s decode is the
1 ms floor, and the 3,264 ms TTFT is the full request time. A usable decode figure needs
a larger cap or an explicit low effort.

Sources: [Niluthon/Xenithium PR #96](https://github.com/Niluthon/Xenithium/pull/96).