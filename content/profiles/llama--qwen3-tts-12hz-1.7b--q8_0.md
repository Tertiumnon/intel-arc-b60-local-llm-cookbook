# llama.cpp · Qwen3-TTS-12Hz-1.7B · Q8_0

Wired, **untested** on this host. GGUF `Qwen/Qwen3-TTS-12Hz-1.7B-Base` talker Q8_0 plus
mmproj; llama.cpp `tts` service on port 8080.

## What is wired here

Preset `tts-qwen3` (llama, context 4096). Switch with `bun run switch:tts`, speak with
`bun run tts "text"` (see `content/text_to_speech/`).

## Recommended params (upstream)

- No llama.cpp sampling published for TTS; `qwen-tts` / vLLM-Omni use `dtype=bfloat16`,
  `max_new_tokens=2048`, checkpoint `generate_config.json` defaults.
- GGUF talker `Q4_K_M` or `Q8_0` (Serveurperso); native bf16, 12 Hz, 10 languages.

## Fit

1.7B Q8_0 fits trivially in 22.71 GiB; context 4096 is generous for speech.

Sources: [Qwen3-TTS card](https://huggingface.co/Qwen/Qwen3-TTS-12Hz-1.7B-Base).