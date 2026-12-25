# arcis · Muse-Glimmer-1.5-30B · INT4 QAT

**Not measured on this host.** Wired 2026-12-25 with the arcis engine's move to
`1.14.0-bmg-g21` (`bun run update:engine:arcis -- --tag=1.14.0`). Runner
`run-muse-glimmer-30b-int4.sh`. Weights `meta-models/Muse-Glimmer-1.5-30B-INT4`
(official INT4 QAT, Apache-2.0, 13.38 GiB; +1.57 GiB vision tower only with
`--vision on`). v1.14.0 is the first engine release with first-class Muse support
(upstream #35); on this card 0xe211 is `CardSupport::Full` there, so the old
`ALLOW_B60_EXPERIMENT` gate is gone.

## What is wired here

Free-form runner tag, no presets (as the Xenithium Muse entry). `--parallel 1 --spec
off --max-len $ARCIS_CONTEXT`; **no `--kv-cache`** - Muse refuses the flag by name
(upstream `src/cli/b70_serve.cc`), the checkpoint's QAT recipe carries the 4-bit
interleaved KV itself. Vision stays off at the engine's default: the tower's VRAM comes
out of the context, which is what the Xenithium Muse runner's rungs traded. Ladder
32,768 / 65,536 / 131,072; the runner caps at 131,072 (`ARCIS_MAX_CONTEXT`). The DFlash
2 drafter (`meta-models/Muse-Glimmer-1.5-30B-INT4-assistant`) is not downloaded;
`--spec auto` finds it once it is in the HF cache. b70-serve names the served model
after the repo id it was started with; its `/health` reports that id and the switch
takes it from there, as for the Qwen4 runner.

## Recommended params (upstream)

- v1.14.0 release notes (1-2x Arc Pro B70, **not this card**): Muse Glimmer 1.5 30B
  writes code at 169 t/s on one card, 218 t/s on two; 251 t/s with 8 requests at once
  (DFlash 2 drafter, thinking off); up to 8 concurrent requests, 262k context by
  default. v1.14.1 is the faster Muse release (253 t/s at 8 requests on one B70).
- Sampling from the checkpoint's `generation_config.json`: `temperature 1.0, top_p
  0.95, top_k 64`; the quality harness applies exactly these for `muse-glimmer`
  (`model--quality.constants.ts`).
- `reasoning_effort` accepts `low | medium | high | xhigh` only (strengths 8/32/256/512,
  `src/server/chat_muse.cc`); `off`/`none` is refused with HTTP 400, so the switch's
  smoke check sends `low` for this model. The engine's default is `xhigh`.
- `thinking_budget_tokens` is honored (the request budget wins, `src/server/server.cc`);
  the switch and `bun run pi` cap it at 8192 per request, as for the Qwen4 runner.

## Measured on this B60

None. Nothing on arcis Muse has run on this card: the switch, the smoke check, speed and
quality are all untested. After the first switch, run `bun run test:model:speed` and
`bun run test:model:quality` at 131,072 and record the figures here.

Sources: [urakozz/intel-arc-inference-server](https://github.com/urakozz/intel-arc-inference-server)
(release v1.14.0, `docs/17-running-models.md`, `src/server/chat_muse.cc`).