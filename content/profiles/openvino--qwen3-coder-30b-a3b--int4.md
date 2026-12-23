# OpenVINO Model Server · Qwen3-Coder-30B-A3B · int4-ov

**Archived, untested.** `openvino-model-server.service` and its model files are kept but
disabled (`content/setup.md` §7). The unit uses `openvino/model_server:2026.4.0-gpu` and
serves `/v3`. Switch to it only for comparison:
`bun run switch --service=openvino --model=OpenVINO/Qwen3-Coder-30B-A3B-Instruct-int4-ov`.

## Recommended params (upstream)

- INT4_ASYM, group_size 128; requires OpenVINO ≥2026.0.0, Optimum Intel ≥1.27.0.
- Sampling from `generation_config.json`: `temperature 0.7, top_p 0.8, top_k 20,
  repetition_penalty 1.05`.
- OVMS example: `--source_model OpenVINO/Qwen3-Coder-30B-A3B-Instruct-int4-ov
  --tool_parser qwen3coder --target_device GPU --cache_size 2 --task text_generation`.
  `cache_size` default 0 (dynamic KV allocation), `max_num_seqs` default 256; plugin
  `KV_CACHE_PRECISION: "u8"` compresses KV.
- int4 weights ≈ 16–18 GB; on 22.71 GiB leave ~4–6 GB for KV — `--cache_size 2` is
  conservative; raise to 4 only if decode quality holds.

## Historical measurements (a different model)

`content/results.md#local-openvino-model-server-qwen38-27b-int4` measured Qwen3.8-27B
INT4 on OVMS, not this Coder pack. The card gives no context number for OVMS — verify
via `GET /v3/models` → `max_model_len` before reusing it; the actual limit is set by
`--shape`/cache, not the card's 262,144.

Sources: [OpenVINO/Qwen3-Coder-30B-A3B-Instruct-int4-ov](https://huggingface.co/OpenVINO/Qwen3-Coder-30B-A3B-Instruct-int4-ov),
[OVMS LLM reference](https://github.com/openvinotoolkit/model_server/blob/main/docs/llm/reference.md).