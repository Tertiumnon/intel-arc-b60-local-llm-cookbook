# Recommendations

For a Harry Potter book or cartoon image, try **Qwen-Image 2.1 Turbo** for a
restrained storybook portrait, **Fantasy Classes XL** for a bright cartoon, or
the **Dungeons & Dragons Painting alternative** for a dynamic painted scene.
These are subjective picks from one sample per configuration; see the
[image comparison](./image_generation/TEST.md#harry-potter-bookcartoon-comparison-november-28-2026)
and choose with `bun run switch:image`.

After the 2026-12-14 cleanup the server holds only Signal Terse Coder i1-Q4_K_M, Qwen4-35B-A3B UD-IQ4_XS (llama.cpp
and Strata UD-Q4_K_XL) and the TTS base, so a table row that names any other model is a candidate to download first,
not something `bun run switch:coding` can select today.

Use `bun run switch:coding` to choose the engine, model, and context. **Keep Strata Flash-Next Coder IQ1_M as the default for Pi**, as previously chosen. The November 27–28 version 3 sweep now provides comparable complex-task results for 12 configurations at 57,344 allocated context and roughly 41K actual input tokens. It is unfinished, with one sample per task: these results guide candidates, not a definitive model ranking. See the [partial sweep](./results.md#partial-57k-complex-sweep-november-2728-2026) for settings, input lengths, and failures.

| Use | Model and approach | Evidence and tradeoff |
|---|---|---|
| Existing default; large context | **Strata Flash-Next Coder IQ1_M** | Latest 57K sweep: 3/5 in 521.1 s, failing TTL LRU behavior and topological sorting. Earlier 131K use remains the basis for the default; the new sweep does not validate 131K quality. |
| Quality-first second opinion; latency acceptable | **Qwen3.8-27B IQ3_M (pearsonkyle), llama.cpp, MTP on**, 57K | Only 5/5 functional result so far, but 4,092.0 s total (68.2 min). TTL alone took 25.7 min and 8,014 output tokens; O(1) complexity still needs manual review. Repeat before adopting as a default. |
| Faster alternative on llama.cpp | **Swift 1.5 Q4_K_M, MTP off**, 57K | 4/5 in 1,946.9 s (32.4 min), the fastest fully answered llama.cpp 4/5 configuration in this snapshot. Failed TTL expired-entry eviction; real agent reliability remains untested. |
| Faster experimental runtime | **Qwen3.8-27B UD-Q4_K_M, arc-lab DFlash2**, 57K | 4/5 in 1,155.8 s (19.3 min), with the same failed TTL check. Base Q4_K_M on llama.cpp without MTP also passed 4/5 but took 2,698.9 s. Prefer llama.cpp for the standard supported path; arc-lab remains experimental. |
| Existing shorter-task fallback | **Signal Terse Coder, llama.cpp, MTP on**, 57K | Latest sweep: 3/5 in 1,368.5 s, failing TTL expiry/size and expression validation. MTP off scored 2/5. Earlier low/medium 16/17 results used older checks and do not outweigh these failures; the template rejects `high`. |
| Historical Pi-focused alternative | **Qwen3.8-27B-pi, llama.cpp**, 64K | Earlier 5/5 complex and two ~27K-input passes, with extra cache/parser/sort and Pi concurrency failures. No result yet in this version 3 sweep. |

Qwen3.8 Q4_K_XL without MTP passed four tasks but truncated TTL at 8,192 output tokens. Qwen3.6 IQ4_XS passed four with MTP on and three with it off; the remaining answers were truncated, not failed quality checks. Neither is established as a better choice by this run. IQ3_M without MTP passed 4/5 and took longer than the MTP run, but one sample does not establish a general MTP quality benefit. Strata IQ2_XS scored 3/5 in 497.5 s, with the same failing tasks as Coder IQ1_M; this is insufficient reason to replace the chosen default.

Dirk's latest saved version 3 run is still marked `running` on its first task, with no answer or verdict; its earlier partial 57K results remain historical evidence only. Greatjedi Arc-tuned Pi and ThinkingCap have no results in this sweep snapshot. (Tiel-Coder, once measured at 49.3 tok/s on a short prompt, has since been removed as deprecated; that figure was never a quality score.) The smaller Greatjedi IQ3_S was previously rejected after a simple commit-request failure.

Context includes input and output. This sweep's roughly 41K inputs plus an 8,192-token output cap fit within 57,344; it does not demonstrate 49K-input or full-window reliability. For coding evaluations use at least 49,152 allocated tokens, record actual input lengths, and check generated code, especially cache expiry, expression validation, and dependency names. A 57K allocation cannot reserve a full 4K output after a 54.5K input.
