# Recommendations

For a Harry Potter book or cartoon image, try **Qwen-Image 2.1 Turbo** for a
restrained storybook portrait, **Fantasy Classes XL** for a bright cartoon, or
the **Dungeons & Dragons Painting alternative** for a dynamic painted scene.
These are subjective picks from one sample per configuration; see the
[image comparison](./image_generation/TEST.md#harry-potter-bookcartoon-comparison-november-28-2026)
and choose with `bun run switch:image`.

## Coding: Qwen4-35B-A3B UD-IQ4_XS on llama.cpp at 131K is the default

Measured on 2026-12-14 with `bun run suite` — nine configurations, all at 131,072
allocated context, one B60, [full table and caveats](./results.md#qwen4-vs-terse-coder-at-131k-december-14-2026).
Decode tok/s is the column that separates them; the prefill numbers in that run are not comparable across rows.

| Use | Model and approach | Evidence and tradeoff |
|---|---|---|
| **Default for coding and Pi** | **Qwen4-35B-A3B UD-IQ4_XS on llama.cpp SYCL, profile `qwen4`, 131,072** (`bun run switch --preset=qwen4-35b`) | 63.02 tok/s decode, 69 ms TTFT, 9/10 basic tasks. Fastest measured answer quality per second on this card, and it fills the whole 128K window the menu recommends. One quality sample, basic group only. |
| Slightly faster, same answers unknown | Same preset with `--spec-type draft-mtp` (`qwen4-35b-mtp`) or the expert cache (`qwen4-35b-moe`) | 65.61 and 64.11 tok/s: **+4% and +2%**, far below the ~1.3x / ~2x these levers claim upstream. Neither row has a quality pass, so take the baseline unless you want the few percent. |
| Lowest latency, small model | Signal Terse Coder i1-Q4_K_M, MTP on, 131,072 (`terse`) | 37.39 tok/s, 152 ms TTFT. No Qwen4-class quality evidence at 131K; its 9–10/10 basic scores come from older script versions at 57K. |
| Strata engine alternative | Strata v0.2.31, Qwen4 UD-Q4_K_XL, 131,072 (`qwen4-strata:ctx128k`) | 54.79 tok/s, 81 ms TTFT — 13% slower decode than llama.cpp, but not a pure engine test: this is UD-Q4_K_XL where the llama.cpp rows ran UD-IQ4_XS. Use it to compare whole stacks, not kernels. |
| Fastest decode measured on this host | Qwen4-35B-A3B W4A16 AutoRound GPTQ on arcis `1.14.1`, 131,072 (`qwen4-arcis`) | 114.5–116.1 tok/s, TTFT 8–10 ms, re-measured 2026-12-26 after the engine move; 10/10 on suite v4 in three runs. Not a like-for-like comparison with the llama.cpp row: different quant and weights, and the suite row above predates v4. See the [December 26 re-measurement](./results.md#arcis-qwen4-35b-w4a16-re-measured-on-1141-december-26-2026). |
| Fastest measured Muse on this host | Muse Glimmer 1.5 30B INT4 on arcis with its DFlash-2 drafter, 131,072 (`muse-glimmer-arcis`) | 77.4–78.8 tok/s, TTFT ~78–81 ms clean, 20/20 on suite v4 in four runs at `low` and `medium`; xe-serve reads 76–86 tok/s on the same checkpoint. Without the drafter it decoded at 25.5 tok/s — the drafter is the difference. See the [December 26 measurement](./results.md#arcis-muse-glimmer-15-30b-int4-at-131k-with-the-dflash-2-drafter-december-26-2026). |

**SYCL switches stay at their defaults.** Sparse flash-attention, `GGML_SYCL_MMID_SCHED=3` and clearing
`GGML_SYCL_XMX_GATHER_TYPES` all measured within 1% of the baseline (inside the ~2 tok/s repeat spread), while turning
`GGML_SYCL_ENABLE_XMX_ESIMD` **off** cost ~2%, so the upstream default is right. These are single runs at one context
with one quant; a switch that only matters at another size may still be worth a look with `bun run tune:list`.

Closed since the December 14 run: Muse Glimmer 30B is measured on arcis and xe-serve at 131,072 (the rows above),
and the complex tasks of suite v4 now have arcis scores for Qwen4 and Muse. Still open: long tasks for every model
(suite v4 has none), a like-for-like suite-v4 score for the llama.cpp Qwen4 row, a hand-checked chat template to
learn which reasoning levels it accepts, Muse at `high`/`xhigh` effort (only `low` and `medium` are measured),
Xenithium beyond the one rung measured since this run (its engine image was rebuilt to v0.3.1 on 2026-12-22 and
Qwen4-35B-A3B int4 measured at 131,072 —
[results](./results.md#xenithium-qwen4-35b-a3b-int4-at-131k-december-22-2026)), every context other than
131,072 on the llama.cpp rows, and the MTP / expert-cache quality question. Image and 3D generation were untouched.

## The models behind the older rows

After the 2026-12-14 cleanup the server held only Signal Terse Coder i1-Q4_K_M, Qwen4-35B-A3B UD-IQ4_XS (llama.cpp)
and Strata UD-Q4_K_XL, plus the TTS base; since then Muse Glimmer 30B INT4 and Qwen4-35B W4A16 GPTQ were added for
arcis and xe-serve, so the two top rows above are selectable today with `bun run switch --preset=…`. A row below
naming one of the November sweep models is still a candidate to download first.

The November 27–28 version 3 sweep compared twelve configurations at 57,344 allocated context on that earlier set —
Strata Flash-Next Coder IQ1_M (3/5 in 521.1 s), Qwen3.8-27B IQ3_M with MTP (5/5 in 4,092.0 s), Swift 1.5 Q4_K_M (4/5 in
1,946.9 s), arc-lab DFlash2 (4/5 in 1,155.8 s), Signal Terse Coder (3/5 in 1,368.5 s) and others. It was unfinished,
one sample per task, and it does not validate any of those models at 131K; see the [partial sweep](./results.md#partial-57k-complex-sweep-november-2728-2026).
Qwen3.8 Q4_K_XL and Qwen3.6 IQ4_XS passed four tasks each with truncated answers rather than failed checks. Dirk's saved
run is still marked `running` on its first task, so it has no verdict. Tiel-Coder was removed as deprecated.

Context includes input and output. The 57K sweep's ~41K inputs plus an 8,192-token cap do not demonstrate a full window;
for coding evaluations use at least 49,152 allocated tokens, record actual input lengths, and read the generated code —
especially cache expiry, expression validation and dependency names. The December 14 run meets that bar on allocation
(131,072) but ran short prompts, so real long-input behaviour for Qwen4 is still unproven here.
