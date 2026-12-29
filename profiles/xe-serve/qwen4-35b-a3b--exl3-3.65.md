# xe-serve · Qwen4-35B-A3B · EXL3 3.65bpw

Measured on this host. Presets `qwen4-xeserve:ctx32k` / `:ctx64k` / base (131,072).
Runner `run-qwen4-35b-exl3-3.65.sh`, native Level Zero build, engine `v0.15.0-rc.4`.
Weights `turboderp/Qwen4-35B-A3B-exl3`, revision `3.65bpw_h5_ng8`, 15.33 GiB, plus the
prompt-lookup n-gram table `/models/xe-serve/ple/ngram_lm4_row128.bin`.

## What is wired here

Switch with `bun run switch --preset=qwen4-xeserve` (or the ctx variants). The runner
passes `--kv-quant int8 --max-concurrent 1 --ngram-table ...`; MTP off.

## Recommended params (upstream)

- 1× Pro B60 (24 GB) recipe from `docs/HARDWARE-SETUP-GUIDE.md` (assumes 32+ GB RAM;
  with 30 GiB, no `--moe-host-gb` needed since the model is 100% VRAM-resident):
  `--max-concurrent 4 --mtp-k 3 --prefill-layer-slice 2 --kv-quant int8 --max-seq
  131072 --prefix-cache --no-vision`. Sampling `T=1.0, top_p=0.95, top_k=20` (never
  `--greedy` for interactive use). The runner here passes bare `--vision` instead of
  `--no-vision` (the 2026-12-29 vision-on default for every model); the measured rows
  below predate it and are text-only.
- Evidence: EXL3 4.17: 97.9 serial / 142.6 MTP-K2; EXL3 3.65: 92.6 / 126.4 MTP-K2.
  `--kv-quant k8v4 --max-seq 1048576` is a B65/B70-only recipe.

## Measured on this B60 (content/results.md)

| Run | Decode tok/s | TTFT ms | Quality | Date |
|---|---:|---:|---|---|
| at 131,072, reasoning off | 89.10 (spread 86.11–91.29) | 51 | 6/10 basic | 2026-12-15 |
| at 65,536, reasoning on | 88.40 (spread 87.84–88.83) | 57 | — | 2026-12-15 |

The 6/10 is the same preset with reasoning **off**; the llama.cpp Qwen4 row (9/10) ran
with reasoning on — not an engine-only comparison.

Sources: [SergiioB/xe-serve](https://github.com/SergiioB/xe-serve)
(`docs/HARDWARE-SETUP-GUIDE.md`, `docs/BENCHMARKS.md`).