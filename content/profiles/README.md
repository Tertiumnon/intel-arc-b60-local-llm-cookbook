# Profiles — recommended params per engine--model--quantization

One file per combination that is actually wired into this cookbook. Each records the
**upstream-recommended** params (model card / engine docs), the **params used here**
(presets, runner profiles, sampling YAML), and the **measurements taken on this host**
(Arc Pro B60, 22.71 GiB usable VRAM, 30 GiB RAM) with links into `content/results.md`.

Research gathered 2026-12-22; numbers predate the latest suite versions where noted.
Nothing here replaces a measurement: run the preset, read `content/results.md`, update
the profile.

| Engine | Model | Quant | Profile | Status on this host |
|---|---|---|---|---|
| llama.cpp | Qwen4-35B-A3B | UD-IQ4_XS | [llama--qwen4-35b-a3b--ud-iq4_xs.md](./llama--qwen4-35b-a3b--ud-iq4_xs.md) | measured, 63.0 tok/s @131K |
| llama.cpp | Signal-3.8-27B Terse Coder | i1-Q4_K_M | [llama--signal-3.8-27b-terse-coder--q4_k_m.md](./llama--signal-3.8-27b-terse-coder--q4_k_m.md) | measured, 35.2–37.4 tok/s |
| llama.cpp | Qwen3.8-27B | UD-Q4_K_XL | [llama--qwen3.8-27b--q4_k_xl.md](./llama--qwen3.8-27b--q4_k_xl.md) | measured; server stopped at 131K |
| llama.cpp | Qwen3-TTS-12Hz-1.7B | Q8_0 | [llama--qwen3-tts-12hz-1.7b--q8_0.md](./llama--qwen3-tts-12hz-1.7b--q8_0.md) | wired, untested |
| Strata | Qwen3.8-Flash-Next-397B | IQ1_M | [strata--qwen3.8-397b--iq1_m.md](./strata--qwen3.8-397b--iq1_m.md) | measured, 28–39 tok/s |
| Strata | Qwen3.8-Flash-Next-397B | IQ2_XS | [strata--qwen3.8-397b--iq2_xs.md](./strata--qwen3.8-397b--iq2_xs.md) | measured, 50.7 tok/s |
| Strata | Inkling-2-Mini | SQ-20 | [strata--inkling-2-mini--sq-20.md](./strata--inkling-2-mini--sq-20.md) | wired, untested |
| Strata | Qwen4-35B-A3B | UD-Q4_K_XL | [strata--qwen4-35b-a3b--ud-q4_k_xl.md](./strata--qwen4-35b-a3b--ud-q4_k_xl.md) | measured, 54.8 tok/s @131K |
| Strata | Qwen4-35B-A3B | IQ3_XXS (GSQ-RCO) | [strata--qwen4-35b-a3b--iq3_xxs.md](./strata--qwen4-35b-a3b--iq3_xxs.md) | wired, untested |
| Xenithium | Qwen4-35B-A3B | W4A16 | [xenithium--qwen4-35b-a3b--w4a16.md](./xenithium--qwen4-35b-a3b--w4a16.md) | measured, 690.6 mean decode @131K |
| Xenithium | Muse-Glimmer-1.5-30B | GPTQ-Int4-G128 | [xenithium--muse-glimmer-1.5-30b--gptq-int4.md](./xenithium--muse-glimmer-1.5-30b--gptq-int4.md) | measured, prefill 1,949 tok/s, 9/9 |
| xe-serve | Qwen4-35B-A3B | EXL3 3.65bpw | [xe-serve--qwen4-35b-a3b--exl3-3.65.md](./xe-serve--qwen4-35b-a3b--exl3-3.65.md) | measured, 89.1 tok/s @131K |
| xe-serve | Muse-Glimmer-1.5-30B | INT4 QAT | [xe-serve--muse-glimmer-1.5-30b--int4.md](./xe-serve--muse-glimmer-1.5-30b--int4.md) | measured, 87.4 tok/s @131K |
| arcis | Qwen4-35B-A3B | W4A16 g64 | [arcis--qwen4-35b-a3b--w4a16.md](./arcis--qwen4-35b-a3b--w4a16.md) | measured, 114.1 tok/s @131K |
| OpenVINO Model Server | Qwen3-Coder-30B-A3B | int4-ov | [openvino--qwen3-coder-30b-a3b--int4.md](./openvino--qwen3-coder-30b-a3b--int4.md) | archived, untested |