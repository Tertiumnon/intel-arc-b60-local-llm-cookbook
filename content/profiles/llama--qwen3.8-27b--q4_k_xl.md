# llama.cpp · Qwen3.8-27B · UD-Q4_K_XL

Historical; not a current preset (see `content/models.md` history). Measured on this host
in October 2026.

## What was wired here

Preset `qwen38-27b-q4xl` / `:ctx64k`, llama.cpp SYCL, streamed requests, one slot.

## Recommended params (upstream)

- Thinking: `temp 1.0, top_p 0.95, top_k 20, presence_penalty 0.0`; non-thinking:
  `temp 0.7, top_p 0.80, top_k 20, presence_penalty 1.5`; `reasoning_effort` default
  `xhigh`.
- Native ctx 262,144 (ext. to 1M via YaRN). vLLM recipe: `--speculative-config
  '{"method":"mtp","num_speculative_tokens":3}'`, `--max-num-batched-tokens 16384`;
  XPU validated on 4× B60/B70 with `--enforce-eager` required.

## Measured on this B60 (content/results.md, Oct 17 2026)

| Context | Basic 10 (low) | Notes |
|---|---:|---|
| 131,072 | 5/10, then **server stopped** | crash looks memory related (hypothesis) |
| 65,536 | 10/10 (46 s avg) | ran to completion |

## Fit

The 131K crash is the reason this model stopped being the default. 65,536 is the safe
rung for this quant on 22.71 GiB.

Sources: [Qwen3.8 card](https://huggingface.co/Qwen/Qwen3.8-27B),
[vLLM Qwen3.8 recipe](https://recipes.vllm.ai/Qwen/Qwen3.8-27B).