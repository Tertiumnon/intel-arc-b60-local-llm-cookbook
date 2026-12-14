# 3D generation: multi-view with Pixal3D

Best local quality path for mesh quality: **Pixal3D Multi Views → 3D** turns four orbit views
(front, left, rear, right) into one higher-fidelity PBR-textured mesh. Native support landed in
ComfyUI core in v0.35.0 (PR #16048, September 2026); the current `comfyui-3d` container ships an
older ComfyUI, so this is **prepared but not wired up yet**.

Hunyuan3D 2.x cannot do this locally: its multi-view mode needs MV weights Tencent never released.

## Weights (done)

```bash
bun run image:download pixal3d-multiview   # or: bun scripts/image--download/image--download.ts pixal3d-multiview
```

Downloads into `/models/comfyui/models`:

| File | Size |
| --- | --- |
| `diffusion_models/pixal3d_multiview_bf16.safetensors` | ~11 GB |
| `diffusion_models/pixal3d_multiview_int8_convrot.safetensors` | ~5.6 GB |
| `clip_vision/dino_v3_L_naf_fp32.safetensors` | ~1.2 GB |

The TRELLIS.2 shape/texture VAEs and DINOv3 encoder (`bun run 3d:download:trellis2`) are shared
with the Pixal3D pipeline and already present. License: Pixal3D is by TencentARC; check it before
commercial use.

## Remaining steps

1. Free the GPU (Strata holds it) and upgrade the ComfyUI runtime in the 3D container to ≥ v0.35
   (bump path: `bun run 3d:image:bump`, currently untested end-to-end on this card).
2. Run the official **Pixal3D: Multi Views to 3D** template with four aligned orbit renders of one
   subject; compare BF16 vs INT8 on the B60 and keep the faster variant.
3. Wire the Kyra worker (`scripts/jobs-3d`) to send all four reference views instead of front-only
   Hunyuan3D, then re-run `TEST.md` against the ticket flow.
