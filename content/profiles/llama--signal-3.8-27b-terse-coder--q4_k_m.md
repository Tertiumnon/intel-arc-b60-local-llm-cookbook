# llama.cpp · Signal-3.8-27B Terse Coder · i1-Q4_K_M

Measured on this host. GGUF `agentionai/Signal-3.8-27B-GGUF:i1-Q4_K_M` (16.9 GiB,
"fast, recommended" per the author), llama.cpp SYCL, one slot.

## What is wired here

Preset `terse` (MTP on, 131,072). Sampling from `model--switch.sampling.yml`: the
Terse-Coder author's set `temp 0.6, top_p 0.95, top_k 20, repeat_penalty 1.05` — the
upstream Signal card also carries `min_p 0.05, presence_penalty 1.0` and asks for
`--no-spec-draft-backend-sampling` on recent mainline MTP; that flag is **not** passed
here yet. Ladder: 32,768 / 65,536 / 131,072 / 262,144.

## Recommended params (upstream)

- Terse-Coder author: `temp 0.6, top_p 0.95, top_k 20, repeat_penalty 1.05` (no min_p —
  vLLM rejects it under MTP spec decode).
- Upstream Signal card recipe: `llama-server -hf ...:AP-Q4_K_XL --jinja -ngl 999 -fa on
  -c 65536 -ctk q8_0 -ctv q8_0 --temp 0.6 ...`; MTP `--spec-draft-n-max 4`.
- KV `q8_0` or f16 (avoid 4-bit V). Upstream numbers are Strix Halo / Vulkan, not B60.

## Measured on this B60 (content/results.md)

| Run | Decode tok/s | Quality | Date |
|---|---:|---|---|
| at 131,072 (vs Qwen4 baseline) | 35.18 (repeat row) | — | 2026-12-14 |
| 32K vs 128K context section | 34.40–39.37 mean gen | — | Nov 2026 |

## Fit

16.9 GiB weights leave ~5.8 GiB for KV at 131,072; fits with f16 KV. The 262,144 rung is
untested and likely needs `--moe-cache` tuning.

Sources: [Signal card](https://huggingface.co/agentionai/Signal-3.8-27B-GGUF),
[llama.cpp SYCL](https://github.com/ggml-org/llama.cpp/blob/master/docs/backend/SYCL.md).