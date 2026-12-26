# Engines

Survey of Intel Arc engines, 2026-12-24. Community metadata (GitHub/HN/Reddit archives), not B60
measurements; what runs here is [setup.md](./setup.md), numbers in [results.md](./results.md).

## Installed here

| Engine | Upstream | Role here |
|---|---|---|
| llama.cpp (SYCL) | [ggml-org/llama.cpp](https://github.com/ggml-org/llama.cpp) | Main text service; speech via the Qwen3-TTS preset |
| Strata | [Niko1221/Strata](https://github.com/Niko1221/Strata) (68.7k★) | Experimental text engine; 55 r/LocalLLaMA threads ([e.g.](https://www.reddit.com/r/LocalLLaMA/comments/1nnvhqb/)) |
| Xenithium | [Niluthon/Xenithium](https://github.com/Niluthon/Xenithium) | Text engine, measured 131,072 |
| xe-serve | [SergiioB/xe-serve](https://github.com/SergiioB/xe-serve) | Level Zero text engine, v0.19.0 |
| Arcis | [urakozz/intel-arc-inference-server](https://github.com/urakozz/intel-arc-inference-server) | Level Zero text engine; B60 `CardSupport::Full` since v1.14.0 (`-bmg-g21` image, installed 2026-12-25) |
| inferzero | [rizagp/inferzero](https://github.com/rizagp/inferzero) | Level Zero text engine, GGUF checkpoints, MTP built in; installed 2026-12-25, unmeasured |
| b-line | [nxtlvlyt/b-line](https://github.com/nxtlvlyt/b-line) | Xenithium fork, native build; Muse-Glimmer W4-g32 + QAT-g256 + DBlaze-P8 at 131,072, unmeasured |
| OpenVINO (OVMS) | [openvinotoolkit/openvino](https://github.com/openvinotoolkit/openvino) | Archived, disabled (`/v3`) |
| ComfyUI (images) | [Comfy-Org/ComfyUI](https://github.com/Comfy-Org/ComfyUI) | Via intel/llm-scaler-omni 0.2.0-b2 |
| Hunyuan3D (3D) | [Tencent-Hunyuan/Hunyuan3D-2.1](https://github.com/Tencent-Hunyuan/Hunyuan3D-2.1) | Via intel/llm-scaler-omni 0.1.0-b8 |

## Candidates not wired in

| Engine | Evidence | Verdict |
|---|---|---|
| llm-scaler (vLLM text) | [intel/llm-scaler](https://github.com/intel/llm-scaler) 606★, vllm-1.5 (2026-10-16); its omni image already serves images here | Top add candidate; Docker-based, needs unit + helper wiring |
| SGLang XPU | [sgl-project/sglang](https://github.com/sgl-project/sglang) 40k★, 2,360 XPU issues, active 2026-12 | Track; omni ships its diffusion stack |
| vLLM XPU | [vllm-project/vllm](https://github.com/vllm-project/vllm), 2,074 XPU issues, active 2026-12 | Track (what llm-scaler wraps) |
| ipex-llm | [intel/ipex-llm](https://github.com/intel/ipex-llm), releases stalled 2025-04; [HN](https://news.ycombinator.com/item?id=43274613) confirms llama.cpp-based | Superseded |
| GPUStack | [gpustack/gpustack](https://github.com/gpustack/gpustack) 6.3k★, pushed 2026-12-24 | Multi-GPU only |
| FastDeploy | [PaddlePaddle/FastDeploy](https://github.com/PaddlePaddle/FastDeploy) 3.7k★, pushed 2026-09 | Watch |
| Ring-0 / chaOS | [HN](https://news.ycombinator.com/item?id=50961785) 2026-12-19, B70 Rust, no CUDA | Novel, unproven |
| arc-llm-lab | [edagher92-coder/arc-llm-lab](https://github.com/edagher92-coder/arc-llm-lab) 15★, llama.cpp wrapper | Redundant |
| LM Studio, LocalAI, llamafile, KTransformers, PowerInfer, MLC-LLM | Not Arc-native (llama.cpp/Vulkan/CUDA front-ends) | Low priority |

## Sources and limits

| Source | Gave | Limit |
|---|---|---|
| [Wayback CDX](https://web.archive.org/cdx/search/cdx) + archived threads | 55 Strata, 4 PowerInfer r/LocalLLaMA threads | reddit.com blocked here; slug search only; new engines unarchived |
| [HN Algolia](https://hn.algolia.com/) | llm-scaler, xe-serve, Ring-0, ipex threads | Sparse points |
| [GitHub API](https://docs.github.com/en/rest) | Stars, pushes, releases, issue counts | Metadata, not benchmarks |