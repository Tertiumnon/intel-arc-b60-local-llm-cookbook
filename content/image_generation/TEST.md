# Image generation: test

## 1. Start

```bash
bun run image:start             # stops the language model, starts ComfyUI, waits for /system_stats
```

## 2. Check the graph without generating

Open `http://<server>:8080/object_info` or submit the workflow; ComfyUI validates every file name against
`/models/comfyui/models`. A `value_not_in_list` error means a model file is missing or misnamed:

| Error mentions | Missing file |
|---|---|
| `unet_name` | `diffusion_models/qwen_image_2.1_turbo_bf16.safetensors` |
| `clip_name` | `text_encoders/qwen3vl_8b_bf16.safetensors` |
| `vae_name` | `vae/qwen_image_2.1_vae_bf16.safetensors` |

## 3. Generate

```bash
bun run image:test --only=goblin       # one image, timed
bun run image:test --only=harry-potter # book-style wizard comparison prompt
bun run image:test                     # all prompts
```

Prompts are in [scripts/image--test/image--test.prompt.yml](../../scripts/image--test/image--test.prompt.yml): goblin, elf, dwarf, orc,
dragon, wizard, Harry Potter, a hands check (five fingers) and a signboard text check ("THE GRINNING GOBLIN").
Images land in `test-results/images/<run>/`; each run adds a line to `test-results/image-runs.jsonl`
(name, selected style, size, seconds, file).

## 4. Judge by eye

- Anatomy: hands, faces, ears of the elf and goblin.
- Text on the sign is spelled correctly.
- Style matches the prompt (oil painting, concept art).
- First 1024x1024 goblin image: 85.1 seconds on the server, including initial model loading (17 November 2026).

## Pass criteria

All eight images are produced without errors, and at least the goblin, elf and text prompts look right.
The 24 GB card must not run out of memory; if it does, use the int8 files or a smaller `--size`.

Status: the goblin image generated successfully and was inspected; the other seven prompts and full pass criteria have not yet been tested.

## Fantasy style LoRA test: November 28, 2026

The six style workflows each generated one 1024×1024 PNG on the B60 using seed
42, 20 Euler/simple steps, LoRA strength 1.0, and the same goblin merchant
prompt plus each style's trigger. FLUX used CFG 1 and guidance 3.5; SDXL used
CFG 7. Time is submission to PNG retrieval, including model loading and polling.
The first FLUX sample loaded the checkpoint; the D&D painting alternative
reloaded it after SDXL. Other FLUX samples used a warm checkpoint.

| Style | Base | Time | Visual observation |
|---|---|---:|---|
| Vintage Fantasy Illustration | FLUX.1-dev FP8 | 66.6 s | Detailed, warm illustration; goblin appears as a wizard rather than a merchant. |
| Dark Fantasy Digital Art Style | FLUX.1-dev FP8 | 43.7 s | Dark, dramatic and detailed; the subject looks more demonic than goblin-like. |
| D&D Art Style Capture | SDXL 1.0 | 51.4 s | Clear goblin merchant in a muted, sketch-like illustration. |
| D&D painting alternative | FLUX.1-dev FP8 | 102.6 s | Warm, saturated painted market; subject is strongly horned. |
| Frazetta oil painting alternative | FLUX.1-dev FP8 | 45.3 s | Dark, painterly interior with a small goblin and additional figures. |
| Boris Vallejo Fantasy Art | FLUX.1-dev FP8 | 45.3 s | Painterly goblin portrait; market is less apparent. |

All six completed without a reported ComfyUI error. These are single samples,
not a full quality comparison: hands, text, larger sizes and the complete
ticket/worker/attachment flow were not tested. The painting and Frazetta
entries are the alternatives identified in [USAGE.md](./USAGE.md). Generated
PNGs and timing records are in the gitignored
`test-results/images/styles-2026-11-28T14-19-17-443Z/` directory.

The six newer styles were also tested on November 28 using the same settings
and a goblin merchant prompt. These timings include model loading and polling:

| Style | Base | Time | Visual observation |
|---|---|---:|---|
| Mythic Fantasy Sharp Lines | FLUX.1-dev FP8 | 115.0 s | Dramatic, dragon-like subject; little merchant detail. |
| Digital Painting DnD | FLUX.1-dev FP8 | 45.3 s | Dark character portrait with pointed ears. |
| DnD Darkest Fantasy | SDXL 1.0 | 42.3 s | Clear green goblin in a lantern-lit street. |
| Fantasy Classes XL | SDXL 1.0 | 9.4 s | Cartoon-like green goblin, isolated character composition. |
| Fantasy Concept Flux | FLUX.1-dev FP8 | 107.2 s | Dark character in a detailed fantasy street. |
| Cosmic Dark Fantasy | FLUX.1-dev FP8 | 48.6 s | Detailed market street; no obvious goblin. |

All six produced an image using the ComfyUI submission code. Results are in
`test-results/images/styles-2026-11-28T18-43-09-264Z/`; the complete job
and attachment flow was not tested for these styles.

## Harry Potter book/cartoon comparison: November 28, 2026

All 15 configurations generated a 1024×1024 image on the B60 with seed 42 and
the `harry-potter` prompt in `image--test.prompt.yml`. LoRA workflows add their own
trigger. FLUX and SDXL used 20 Euler/simple steps; Qwen used its eight-step
workflow. Each model family uses different sampling, so equal seeds do not
produce identical compositions. Times include loading and polling; Qwen and
the FLUX base also waited briefly for another queued image.

| Configuration | Time |
|---|---:|
| Qwen-Image 2.1 Turbo | 149.7 s |
| Vintage Fantasy Illustration | 104.8 s |
| Dark Fantasy Digital Art Style | 44.3 s |
| Dungeons & Dragons Art Style Capture | 38.6 s |
| Dungeons & Dragons Painting (alternative) | 104.7 s |
| Frank Frazetta Oil Painting (alternative) | 40.4 s |
| Boris Vallejo Fantasy Art | 46.4 s |
| Mythic Fantasy Sharp Lines | 42.3 s |
| Digital Painting DnD | 42.3 s |
| DnD Darkest Fantasy | 40.3 s |
| Fantasy Classes XL | 10.2 s |
| Fantasy Concept Flux | 100.6 s |
| Cosmic Dark Fantasy | 42.3 s |
| FLUX.1-dev FP8 base | 46.3 s |
| SDXL 1.0 base | 40.4 s |

Subjectively, Qwen was the clearest restrained storybook portrait; Fantasy
Classes XL was a bright, simple cartoon; and the D&D painting alternative
made a more dynamic, colorful illustrated scene. The remaining outputs range
from soft cartoon portraits to dark fantasy. This is one sample per
configuration, not a general ranking. The full-size PNGs, labeled contact
sheet and browser gallery are in the gitignored
`test-results/images/harry-potter-2026-11-28T18-48-57-741Z/` directory.
