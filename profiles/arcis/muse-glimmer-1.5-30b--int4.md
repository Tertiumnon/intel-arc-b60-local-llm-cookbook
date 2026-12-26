# arcis · Muse-Glimmer-1.5-30B · INT4 QAT

**Not measured on this host.** Wired 2026-12-25 with the arcis engine's move to
`1.14.0-bmg-g21` (`bun run update:engine:arcis -- --tag=1.14.0`); the engine moved to `1.14.1-bmg-g21` on
2026-12-26 and the DFlash-2 drafter was downloaded the same day. Runner
`run-muse-glimmer-30b-int4.sh`. Weights `meta-models/Muse-Glimmer-1.5-30B-INT4`
(official INT4 QAT, Apache-2.0, 13.38 GiB; +1.57 GiB vision tower only with
`--vision on`). v1.14.0 is the first engine release with first-class Muse support
(upstream #35); on this card 0xe211 is `CardSupport::Full` there, so the old
`ALLOW_B60_EXPERIMENT` gate is gone.

## What is wired here

Free-form runner tag `muse-glimmer-30b-int4`, plus the `muse-glimmer-arcis` preset
family (base 131,072, `:ctx32k`, `:ctx64k`) that carries the checkpoint's
recommended sampling and the thinking budget on every switch; the coding menu row
uses the preset. `--parallel 1 --spec
auto --max-len $ARCIS_CONTEXT`; **no `--kv-cache`** - Muse refuses the flag by name
(upstream `src/cli/b70_serve.cc`), the checkpoint's QAT recipe carries the 4-bit
interleaved KV itself. Vision stays off at the engine's default: the tower's VRAM comes
out of the context, which is what the Xenithium Muse runner's rungs traded. Ladder
32,768 / 65,536 / 131,072; the runner caps at 131,072 (`ARCIS_MAX_CONTEXT`). The DFlash
2 drafter (`meta-models/Muse-Glimmer-1.5-30B-INT4-assistant`, 1.7 GB) is in the HF cache (downloaded 2026-12-26);
`--spec auto` attaches it at load and the engine picks K (≤ 15). b70-serve names the served model
after the repo id it was started with; its `/health` reports that id and the switch
takes it from there, as for the Qwen4 runner.

## Recommended params (upstream)

- v1.14.0 release notes (1-2x Arc Pro B70, **not this card**): Muse Glimmer 1.5 30B
  writes code at 169 t/s on one card, 218 t/s on two; 251 t/s with 8 requests at once
  (DFlash 2 drafter, thinking off); up to 8 concurrent requests, 262k context by
  default. v1.14.1 is the faster Muse release (253 t/s at 8 requests on one B70); installed here 2026-12-26.
- Sampling from the checkpoint's `generation_config.json`: `temperature 1.0, top_p
  0.95, top_k 64`. The `muse-glimmer-arcis` presets send exactly these on every
  live request instead of leaving them to the engine's defaults, and the quality
  harness applies the same three for `muse-glimmer`
  (`profiles/model--quality.sampling.yml`, loaded by `model--quality.constants.ts`).
- `reasoning_effort` accepts `low | medium | high | xhigh` only (strengths 8/32/256/512,
  `src/server/chat_muse.cc`); `off`/`none` is refused with HTTP 400, so the switch's
  smoke check sends `low` for this model. The engine's default is `xhigh`.
- `thinking_budget_tokens` is honored (the request budget wins, `src/server/server.cc`);
  the presets carry it per request, the switch's generic arcis fallback caps a
  free-form switch at 8192 the same way, and `bun run pi` caps it likewise, as for
  the Qwen4 runner.

## Measured on this B60

None. The first switch and its post-switch smoke check ran on 2026-12-25 (the
`current:` block in the yml beside this file), but that switch used the free-form
runner tag before the presets existed, so it carried only the generic 8,192-token
budget fallback. Its harness probes read 25.5 tok/s decode under `--spec off` (the journal said "speculative
decoding off") — the figure that motivated downloading the drafter and flipping the runner to `--spec auto` on
2026-12-26. Speed and quality are untested: no row in `content/results.md`.
After the next switch, run `bun run test:model:speed` and `bun run test:model:quality`
at 131,072 and record the figures here.

Sources: [urakozz/intel-arc-inference-server](https://github.com/urakozz/intel-arc-inference-server)
(release v1.14.0, `docs/17-running-models.md`, `src/server/chat_muse.cc`).