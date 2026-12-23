# llama.cpp · Qwen4-35B-A3B · UD-IQ4_XS (Unsloth)

Measured on this host. GGUF `unsloth/Qwen4-35B-A3B-GGUF:UD-IQ4_XS` (two shards), llama.cpp
SYCL Docker, one slot, 131,072 rung.

## What is wired here

Presets (`model--switch.preset.yml`): `qwen4-35b` (MTP off, profile `qwen4`:
`--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU`), `qwen4-35b-mtp`
(MTP on), `qwen4-35b-moe` (profile `qwen4-moe-cache`, `--moe-cache-mib 4096`).
Sampling flags live in this profile's `.yml` (baseline `qwen4`). Ladder: 32,768 / 65,536 /
131,072 / 262,144.

## Recommended params (upstream)

- Sampling, thinking: `temp 1.0, top_p 0.95, top_k 20, min_p 0.0, presence_penalty 0.0,
  repeat_penalty 1.0`; non-thinking: `temp 0.7, top_p 0.80, top_k 20, presence_penalty 1.5`.
- `reasoning_effort` default `high` (`xhigh/high/low/off`); `preserve_thinking` on.
- MTP: `--spec-type draft-mtp --spec-draft-n-max 2` (acceptance ~0.89@1, ~0.68@2).
- Native ctx 1,048,576; cap 131,072–262,144 on 22.71 GiB. `--moe-cache-mib` ~2× decode on
  a 24 GB card. Upstream MTP/engram figures are 24 GB RTX 4090 / RX 7900 XTX, not B60.

## Measured on this B60 (content/results.md)

| Run | Decode tok/s | TTFT ms | Quality | Date |
|---|---:|---:|---|---|
| `qwen4-35b` at 131,072 | 63.02 (spread 62.82–63.2) | 69 | 9/10 basic | 2026-12-14 |
| same, SYCL gather/XMX switches | within 1% of baseline | — | — | 2026-12-14 |

MTP on is measured in the Terse-Coder comparison section; the MTP-only preset has no
standalone row.

## Fit

UD-IQ4_XS two shards load with the engram-on-SSD offload; 131,072 KV fits in 22.71 GiB
with `--moe-cache-mib 4096` reserved for decode. 262,144 is the ceiling for this host.

Sources: [Unsloth Qwen4 docs](https://unsloth.ai/docs/models/qwen4),
[Qwen4 card](https://huggingface.co/Qwen/Qwen4-35B-A3B),
[llama.cpp SYCL](https://github.com/ggml-org/llama.cpp/blob/master/docs/backend/SYCL.md).