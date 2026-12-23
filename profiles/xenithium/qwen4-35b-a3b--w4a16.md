# Xenithium · Qwen4-35B-A3B · W4A16 AutoRound

Measured on this host (Dec 22, 2026). Runner tag `qwen4-35b-a3b-w4a16`
(`run-qwen4-35b-a3b-w4a16.sh`), `xenithium:beta` image, Docker, engine `v0.3.1`.
Weights `Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound`, int4, 15.5 GiB of experts
on the card.

## What is wired here

Xenithium has no presets: `switch --service=xenithium --model=qwen4-35b-a3b-w4a16`
(free-form runner tag, validated by the helper). One card (`XEN_Q38_TP=1`), MTP
self-drafting, int8-v4 KV, 4 slots. Ladder: 32,768 / 65,536 / 131,072 / 262,144.

## Recommended params (upstream)

- Single-card preset `qwen4-35b-a3b.tp1.env` (TP=1; no `XEN_MAX_CONTEXT`, only
  `XEN_CONTEXT`): `XEN_SLOTS=4, XEN_CONTEXT=262144, XEN_KV=int8-v4,
  XEN_KV_POOL_TOKENS=1048576, XEN_MTP=self, XEN_PREFILL_CHUNK=4096, XEN_VISION=1,
  XEN_PREFIX_CACHE=1, XEN_PREFIX_CACHE_GIB=4, XEN_GRAPHS=1, XEN_RESERVE=3`.
- Sampling: no Qwen4-specific values shipped; `XEN_TEMPERATURE/TOP_P/TOP_K` default to
  the model-card values (Qwen3.8 family: 1.0 / 0.95 / 20); `XEN_THINKING=auto`.
- The measured one-card launch in `docs/qwen4-35b-a3b.md` was on **B65 (32 GB)**:
  `--context 524288 --kv-pool-tokens 786432 --prefill-chunk 8192 --slots 4`, DFlash2 —
  do not use those on 22.71 GiB. The shipped TP1 preset is the right starting point.

## Measured on this B60 (content/results.md, Dec 22 2026)

| Run | Decode tok/s | TTFT ms | Prefill tok/s | Quality |
|---|---:|---:|---:|---|
| at 131,072 | 690.62 mean (unstable; overall 136.53–141.40) | 1,215 | 5,058.5 | 9/9 |

The 690.62 mean is carried by one run and should not be read as a steady rate; the
overall throughput column is the stable one.

Sources: [Niluthon/Xenithium](https://github.com/Niluthon/Xenithium)
(`docs/qwen4-35b-a3b.md`, `docs/server-env.md`).