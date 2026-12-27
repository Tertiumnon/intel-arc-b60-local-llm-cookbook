# Nemochonk-Nano-95B-A7B (Mistral 5 Nano Preview) on llama.cpp, UD-IQ2_XXS

## What this is

[Mistral 5 Nano Preview](https://huggingface.co/mistralai/NemoChonk-Nano-95B-A7B-Preview), "Nemochonk": a 95.2B-parameter
(6.7B active) MoE jointly pretrained by Mistral and NVIDIA, released 2026-12-16 under the Mistral 5 Ecosystem
Open-Weight License. Text and image input, tool calling, 1M context, Tekken v15 tokenizer.

llama.cpp carries the architecture since 2026-12-17 (PR #35028); the installed `ghcr.io/ggml-org/llama.cpp:server-intel`
image (built 2026-12-21 from upstream master, build 13559) contains it. Xenithium and B-Line also support the arch
(since v0.4.0) but their settings refuse `XEN_TP=1` - "nemochonk runs on two or four cards" - so on this single-B60
host only llama.cpp can serve it.

## Why this quant

The card has 22.71 GiB VRAM; the host has 30 GiB RAM. Every Nemochonk checkpoint the engines ship is above what one
card holds (the MXFP4 original is 53.4 GiB), so the question is which GGUF fits once experts leave VRAM. Unsloth's
UD-IQ2_XXS is the smallest build at 26.8 GiB (imatrix-quantized 2-bit, avg top-1 79% in their KLD table); its expert
tensors (`blk.N.ffn_*_exps.weight`, MXFP4 originals re-quantized) total roughly 24 GiB and go to system RAM through
the helper's `nemochonk` profile (`--load-mode mmap --lazy-mode on -ot exps=CPU`), leaving trunk, attention and KV on
the card. This is the same engram/offload pattern the Qwen4 rows use, applied to expert tensors instead of the
embedding table.

## Status: measured on this B60, 2026-12-27

The load that was the experiment passed: the installed SYCL image runs the arch (PR #35028 never tested SYCL
upstream), the health and response checks pass, and the expert-offload recipe holds 26.7 GiB of process RAM
against a 30 GiB host.

Decode reads ~1.8 GiB of active experts per token from RAM (2-bit, 6.7B active), so the number below is
RAM-bandwidth-bound, not a GPU number. MTP is off in the recommended variant: Nemochonk's MTP layers ship as a
separate draft GGUF; the helper now wires it (`nemochonk-mtp`, `nemochonk-mtp-moe` via `--model-draft`) and it
measured slower than the plain cache variant, so the default stays `nemochonk-nano-moe`.

## Measured

| Rung | Decode | TTFT | Prefill (server prompt timing) | Quality |
|---|---|---|---|---|
| 32,768 | 26.4 tok/s avg (25.95-26.84) | 192 ms | 13.0 tok/s at 1,263 tokens (warm-up run) | not run (below the suite's 49,152 floor) |
| 131,072 | 26.75 tok/s avg (26.70-26.78) | 192 ms | 128.8 tok/s at 1,264 tokens | 10/10 pass, 855.5 s total, template-default reasoning |
| 131,072 + 4 GiB expert cache (`nemochonk-nano-moe`) | 32.19 / 32.65 tok/s avg in two runs | 163-166 ms | 21-22 tok/s (server prompt timing, warm-up run) | not re-run |
| 131,072 + MTP draft + cache (`nemochonk-nano-mtp-moe`) | 29.06 tok/s avg (25.30-31.47) | 208-274 ms | 93.2 tok/s at 1,266 tokens | not run |

Peak process RAM 26.7 GiB at 131,072 without the cache, 25.7 GiB with it, 27.8 GiB with the draft. The quality
suite has no `model--quality.reasoning.ts` entry for this model, so those tasks ran once at the template default
with no `reasoning_effort`; the 2-bit rung passes every basic task. The prefill figures at 32,768 and with the
cache came off warm-up runs under contention and are not comparable with the 131,072 one.

The expert cache is the win (+20% decode); the MTP draft costs more than it gains at this quant (draft
verification overhead exceeds acceptance), so it is wired but not recommended. On speculative-decoding names:
llama.cpp's installed build lists `--spec-type` values `draft-dflash`, `draft-dflash2`, `draft-dspark`,
`draft-lilicorr`, `draft-eagle3`, `draft-mtp` and ngram variants - "DFlash"-style drafters need per-model draft
weights, and Nemochonk's shipped drafter is its MTP head. "DCash" itself is not a llama.cpp or Xenithium feature
(zero hits in both); it is a crypto-wallet project on GitHub.