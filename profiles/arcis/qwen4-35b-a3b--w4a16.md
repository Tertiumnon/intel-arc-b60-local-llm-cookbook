# arcis · Qwen4-35B-A3B · W4A16 g64 AutoRound

Measured on this host (Dec 15, 2026). Presets `qwen4-arcis:ctx32k` / `:ctx64k` / base
(131,072), plus `:temp06` and `:effort-low` (the repetition-loop test, untested), and
`:ctx256k` (untested). Runner `run-qwen4-35b-w4a16.sh`, urakozz/intel-arc-inference-server
`1.9.1`, Docker, hand-written Level Zero kernels, `ALLOW_B60_EXPERIMENT=1`. Weights
`urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ`, 19.5 GB, plus the 20.8 GB `ple-int8`
n-gram table.

## What is wired here

All presets carry `thinking_budget_tokens: 8192`. The runner (reworked 2026-12-26, verified by a live
switch) passes `--parallel 1 --spec auto --max-len 131072 --kv-cache int8 --prefill-backend l0-int8
--prefill-chunk 2048 --prefix-split-last --n-gram-location auto`, with `B70_HOST_MARGIN_GB=4` and
`--ulimit memlock=-1` on the `docker run`. `--spec auto` attaches the DFlash 2 drafter from the HF cache
(the runner ran `--spec off` until 2026-12-26, so the published 116.1 tok/s is the no-drafter figure;
the 131,072 rung needs a re-measure with the drafter). `--n-gram-location auto` resolves to `ssd` on this
30 GiB host: the engine's own plan says host memory does not hold the 20.8 GB table at a 4 GiB margin, so
the rows stay on the drive (upstream: within ~1% of `ram` for prompts on a fast NVMe). The 262,144 rung
needs `ARCIS_MAX_CONTEXT=262144` and `--kv-cache int8` in the runner.

## Recommended params (upstream)

- B60 recipe: `--parallel 1 --n-gram-location ram --prefill-chunk 2048 --kv-cache int8
  --prefix-split-last`. `--n-gram-location ram` pins a **20.8 GB** table with
  `B70_HOST_MARGIN_GB` default 16 GiB free — on 30 GiB that will not fit; use `ssd` or
  `auto`, or lower the margin (64 GB host: `B70_HOST_MARGIN_GB=4`).
- `--max-len auto` = largest that fits: 262,144 (bf16 KV) / 524,288 (int8 KV); at 8
  requests: 131,072 / 262,144. Only `bf16|int8` KV. `--prefill-backend l0-int8` (+17%
  prompt speed at 4k; lossy by design).
- Sampling: checkpoint `temperature 1.0, top_p 0.95, top_k 20`; engine adds built-in
  `presence_penalty 1.5` when thinking is off, `0` when on; keep `top_k ≤ 64`.
  `reasoning_effort` `xhigh | high (default) | low | off` (`medium` refused).

## Measured on this B60 (content/results.md, Dec 15 2026)

| Run | Decode tok/s | TTFT ms | Prefill tok/s | Quality |
|---|---:|---:|---:|---|
| at 131,072, reasoning on | 114.06 (spread 112.09–115.22) | 14 | 4,326.8 | 14/17 |

Throughput includes chain-of-thought (97–252 of 256 tokens were reasoning). The 262k
planner figure is a 32 GB-card value; this card's planner refuses what does not fit.

Sources: [urakozz/intel-arc-inference-server](https://github.com/urakozz/intel-arc-inference-server)
(`docs/01-hardware.md`, `docs/benchmarks.md`).