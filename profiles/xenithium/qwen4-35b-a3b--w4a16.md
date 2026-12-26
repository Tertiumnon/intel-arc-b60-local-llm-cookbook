# Xenithium · Qwen4-35B-A3B · W4A16 AutoRound

Measured on this host (Dec 22 and Dec 25–26, 2026). Runner tag `qwen4-35b-a3b-w4a16`
(`run-qwen4-35b-a3b-w4a16.sh`), `xenithium:beta` image — rebuilt from the PR #96 head
(`e3045f1`) on 2026-12-22, the build the Dec 25–26 rows ran on — Docker.
Weights `Wrapzee/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound`, int4, 15.5 GiB of experts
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

## Measured on this B60 (content/results.md, Dec 22 and Dec 25–26 2026)

| Run | Decode tok/s | TTFT ms | Prefill tok/s | Quality |
|---|---:|---:|---:|---|
| at 131,072 (v0.3.1 image, Dec 22) | 690.62 mean (unstable; overall 136.53–141.40) | 1,215 | 5,058.5 | 9/9 |
| at 131,072 (rebuilt image, Dec 25–26) | 138.83–144.96 mean per run (134.06–147.35 per completion) | 35.5–37.0 mean (34.2–41.8) | 4,284.3–5,913.9 | 10/10 ×2 (suite v4, template default + `high`) |

The 690.62 mean is carried by one run and should not be read as a steady rate; the
overall throughput column is the stable one. The Dec 25–26 rows are the rebuilt image
(PR #96 head `e3045f1`): decode is stable across runs, TTFT drops from 1,215 ms to
~37 ms, and the quality pass is on the current 10-task suite at the template default
and at explicit `high` (byte-identical answers). Published figures and the full story
are in
[content/results.md](../../content/results.md#xenithium-qwen4-35b-a3b-w4a16-re-measured-on-the-rebuilt-image-december-26-2026).

Sources: [Niluthon/Xenithium](https://github.com/Niluthon/Xenithium)
(`docs/qwen4-35b-a3b.md`, `docs/server-env.md`).