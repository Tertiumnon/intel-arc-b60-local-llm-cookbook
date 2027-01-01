# Changelog

## [Unreleased]

### Removed

- **Switches no longer write to the git-tracked profile ymls.** A successful switch used to append a `current:`
  block (identifier, context, `switched_at`) to the matching `profiles/<engine>/<model>--<quant>.yml`, so every
  switch — including re-selecting the same model, where only the timestamp moved — dirtied the working tree and
  the committed block could drift from what the server actually ran. `scripts/model--switch/model--switch.profile.ts`
  and its test are deleted, the three stale `current:` blocks are gone, and the profile ymls are static config
  again; what is live is read from the server (`bun run list`) or the local `.env` a switch updates.

### Changed

- **Vision is on by default for every model.** The switch no longer starts a model text-only: `model--switch.ts`
  reports `input: ["text", "image"]` unless a llama preset ships without an mmproj (Signal Terse), the Strata setup
  invocation passes `--vision yes`, and every Qwen4/Nemochonk llama preset now downloads its `mmproj-F16.gguf`
  (their `tested: true` rows flip to `false` — the measurements were text-only). Server runners follow: Xenithium
  Qwen4/qwen38 take `XEN_VISION=1` (the shipped `.tp1` preset's default), arcis runners pass `--vision on`, b-line
  passes `--vision 1 --vision-model .../Vision-Q8`, xe-serve runners pass bare `--vision`, and inferzero finds
  `mmproj-Qwen4-35B-A3B-UD-IQ4_XS-f16.gguf` (downloaded 2026-12-29) beside its GGUFs automatically. The one
  exception is Xenithium Muse Glimmer: its 4.45 GiB tower reservation leaves room for only 10,432 tokens, below
  the lowest rung, so it keeps `XEN_VISION=0` (the 2026-12-22 failure is unchanged). Every vision-on load is a new
  memory point: re-run `test:speed`/`test:quality` before quoting a figure.
- **arcis runners now follow upstream's B60 recipe.** The Qwen4 runner ran `--spec off` (the DFlash 2 drafter sat
  unused in the HF cache) and `l0` prefill; it now takes `--spec auto`, `--prefill-backend l0-int8`,
  `--prefill-chunk 2048`, `--prefix-split-last`, `--n-gram-location auto` (resolves to `ssd` on this 30 GiB host)
  and `B70_HOST_MARGIN_GB=4`. The Muse runner gains `l0-int8` + `prefix-split-last` and its cap is now 262,144
  (verified to load); both runners carry `--ulimit memlock=-1` so the prefix cache stays pinned. The stale
  `ALLOW_B60_EXPERIMENT` note in `arcis.service` and the `muse-glimmer-arcis:ctx256k` preset (new, untested) match.
  The post-drafter re-measure is published in `content/results.md` (114–116 tok/s, 10/10 on suite v4 in three
  runs); the pre-drafter figures stay for history.
- **Default reasoning is now `high` for every model.** The quality harness runs `["high"]` when no
  `--efforts` is given (a model whose verified levels stop below high falls back to its highest known
  level, e.g. Signal's medium), `bun run pi` probes `high` first, and a switch puts
  `reasoning_effort: high` underneath every preset's own params. b-line is the one exception: its Muse
  template leaves `content` empty on any effort field, so it keeps no default effort (the smoke check
  asks for thinking off instead).
- **Qwen4-35B-A3B's reasoning levels are verified on Xenithium, and Terse Coder's list lost an unverified
  `none`.** The quality suite's reasoning table had `null` for Qwen4 — every run collapsed to one pass with
  `reasoning_effort` left out — and listed `none/low/medium` for Terse Coder although no recorded suite ever
  ran `none`. Verified against the live Xenithium server on 2026-12-26 (engine commit `e3045f1`,
  `src/text/chat/template_qwen4.cpp`): the template accepts `xhigh/high/low/off`, aliases `medium/minimal/none`
  to `high/low/off`, defaults an absent field to `high`, and `none/off` pre-fills an empty think block while the
  rest are instructions the model follows, not hard budgets. Qwen4 now lists `none/low/high/xhigh` (medium
  excluded — it is the high instruction), so the default run asks for `high` instead of collapsing; Terse Coder
  lists `low/medium`. The `pi--setup` comment claiming "Qwen4 accepts only low/high/xhigh" was the compat
  jinja's vocabulary, not the live engine's, and is corrected; the switch's smoke field (`none` → off) was
  already right.

### Added

- **Playwright MCP for Pi (`bun run playwright`).** A local `@playwright/mcp` stdio server next to Pi,
  driving a headed Chromium with a persistent profile (`~/.cache/playwright-mcp/profile`) so JS-heavy and
  bot-protected sites render and cleared challenges stay cleared. `scripts/playwright--setup/` merges a
  `deferred`-exposure entry into `~/.pi/agent/mcp.json` (other servers kept, old file kept as `.previous`),
  installs Playwright's Chromium when the cache has none, and verifies with `pi mcp list`. Headed by
  default when a display is present; `-- --headless` forces headless.
- **b-line is fully wired now.** It had a helper entry, unit and runner but no update path, profile or
  docs section. It now has `bun run update:engine:b-line` / `rollback:engine:b-line` (checkout to a release
  tag, rebuild `xenithium-server` with `scripts/build-host.sh`, rollback state under
  `/models/b-line/.cookbook-rollback/`), a `b-line` row in `bun run versions`, a `profiles/b-line/`
  pair, `muse-glimmer-b-line` presets at 32k/64k/128k, a section 9 in `content/setup.md`, and a
  `bline-muse-glimmer` row in the benchmark suite matrix. An attempted move to the newest release
  `v1.5.7` failed at the final SYCL link (icpx `llvm-foreach` segfault, even with the other services
  stopped and `-j 1`), so the engine stays at the known-good `v1.4.0-rc1` — `update:engine:b-line` is
  the command to retry once that link is fixed upstream.
- **Nemochonk (Mistral 5 Nano) has llama.cpp presets.** `nemochonk-nano` at 32k/64k/128k/256k serves the 26.8 GiB
  UD-IQ2_XXS build with a new helper `nemochonk` profile that routes every MoE expert tensor to system RAM and maps
  the file lazily - the only quant this 24 GB card can hold, and the only engine that can serve the arch on one card
  (Xenithium/B-Line refuse `XEN_TP=1`). Measured 2026-12-27: 26.75 tok/s decode and 10/10 quality tasks at
  131,072 with experts in system RAM (26.7 GiB peak process RAM); the SYCL backend runs the arch despite
  upstream never testing it there.
- **Nemochonk decode improvements measured 2026-12-27.** `nemochonk-nano-moe` adds a 4 GiB GPU cache for the
  CPU-held experts (`--moe-cache-mib`, the same pattern as `qwen4-moe-cache`): 32.19-32.65 tok/s decode vs 26.75
  without it, and it is what stays switched on. `nemochonk-nano-mtp`/`-mtp-moe` wire the model's separate MTP
  draft GGUF via `--model-draft` (new helper profile flag, with a host-side existence check); measured 29.06
  tok/s with the cache - slower, so wired but not recommended. The draft-only variant was not re-measured after
  its container-path fix. llama.cpp's `--spec-type` also lists `draft-dflash`/`draft-dflash2`/`draft-dspark`/
  `draft-lilicorr`, which need per-model draft weights Nemochonk does not ship; "DCash" is not a llama.cpp or
  Xenithium feature.

### Changed

- **128k is now the default context everywhere a switch picks one without `--context`.** The runner-service
  branches (xenithium, b-line, xe-serve, inferzero, arcis) ignored the preset's own `context` and fell through to
  the runner's startup default — 32,768 on the arcis runners — so `--preset=muse-glimmer-arcis` served 32,768
  while the menu recommended 131,072. The switch now passes the preset context, else the preferred rung from
  `profiles/model--switch.constants.yml` (131,072); strata clamps it to the registry's hardware ceiling instead of
  the base config's smaller `--max-context`. The runner startup defaults on the server moved to 131,072 (arcis ×2
  32,768 →, xe-serve Qwen4 65,536 →, xenithium qwen38 49,152 →), and `.env.example` plus the openvino display
  fallback moved off 16,384 (off the ladder). The menu, the benchmark matrix and the quality harness already
  defaulted to 128k; the INSTALL.md and USAGE.md examples follow.

- **Muse Glimmer on arcis now loads with its DFlash-2 drafter, and the engine moved to 1.14.1.** The measured decode
  on arcis was 25.5 tok/s against 76–86 tok/s for the same checkpoint on xe-serve: the runner passed `--spec off`
  and the drafter (`meta-models/Muse-Glimmer-1.5-30B-INT4-assistant`, 1.7 GB) was not in the HF cache, so
  `b70-serve` logged "speculative decoding off" and ran one release behind (its own log announced 1.14.1). The
  drafter is now downloaded into `/models/.hf-cache/hub`, the runner passes `--spec auto` (upstream's default: it
  attaches the cached drafter, the engine picks K ≤ 15), and `bun run update:engine:arcis` moved the image to
  `1.14.1-bmg-g21` (rollback state saved under `/models/arcis/.cookbook-rollback/`). Measured 2026-12-26 at
  131,072 after the preset switch: decode 77.4–78.8 tok/s across three speed runs against 25.5 under `--spec off`,
  quality 20/20 in four quality runs; the figures are in the profile and `content/results.md`.

- **`content/results.md` and `content/recommendations.md` now publish the December 26 arcis measurements.** The
  Muse row publishes the clean 10:00 run (78.78 tok/s decode, 77.6 ms TTFT) with the 09:45 queueing artifact
  explained and four 20/20 quality runs, and a new section re-measures arcis Qwen4-35B W4A16 on 1.14.1
  (114–116 tok/s, 10/10 on suite v4 in three runs) to show the engine move cost nothing. The recommendations table
  names both as the fastest measured configurations and its open-items list reflects what suite v4 closed.

- **The Muse Glimmer switch on arcis now applies the recommended settings.** The `muse-glimmer-arcis` preset
  family (base 131,072, `:ctx32k`, `:ctx64k`) carries the checkpoint's `generation_config.json` sampling
  (`temperature 1.0`, `top_p 0.95`, `top_k 64`) and the 8,192-token thinking budget, and the coding menu's Muse
  row uses them, so every switch sends them explicitly instead of leaving sampling to the engine's defaults and
  thinking at the engine's `xhigh`. The free-form runner tag still works, but then only the generic budget
  fallback applies. The profile yml declares the preset name alongside the runner tag.

- **The speed and quality harnesses now measure at the recommended settings instead of overriding them.**
  `test:speed` sent `temperature 0.7` on every request, silently replacing the recommended sampling the
  switch installs from the model profile; the field is now left out of the request unless
  `SPEED_TEST_TEMPERATURE` names one (`.env` and `.env.example` ship it empty). Both harnesses read the
  server's loaded context from the `/models` metadata (`meta.n_ctx` / `max_model_len`), print it in the
  report, and record it in the saved run and `runs.jsonl`; below the 131,072 benchmark rung - the
  AGENTS.md ladder's documented allocation - the output says the run is a diagnostic, not a benchmark. The
  quality harness's per-model sampling overrides moved from TypeScript into
  `profiles/model--quality.sampling.yml`, validated at load like the switch's preset params; the comparison
  baseline itself is unchanged, because identical sampling across engines is what makes cross-model scores
  comparable. New module `scripts/model--test/model--test.config.ts` with tests for the config, the request
  body and the context extraction.

- **`muse-glimmer` quality runs now use the upstream recommended settings instead of the cookbook baseline.** The
  reasoning table now lists the four levels the checkpoint's Jinja template accepts (`low`/`medium`/`high`/`xhigh`,
  verified against the live B60 on 2026-12-25; `off` is rejected), so a run asks for `low` then `medium` rather than
  falling back to the template's `xhigh` default — the one that ran away on `complex-sudoku`. Sampling is taken from
  the checkpoint's `generation_config.json` (`temperature 1.0`, `top_k 64`, `top_p 0.95`), applied per model via
  `samplingFor` in `model--quality.constants.ts`; other models keep the baseline.

- **`content/results.md` and `content/recommendations.md` now publish the Xenithium Qwen4 re-measurement on the
  rebuilt image.** Three speed runs (2026-12-25/26) and two quality runs on the PR #96-head image (`e3045f1`,
  rebuilt 2026-12-22 16:14 UTC) put Qwen4-35B W4A16 at 138.8–145.0 tok/s decode means (134.1–147.4 per
  completion) with 34–42 ms TTFT at 131,072 — stable across runs, where the v0.3.1 image's decode swung between
  264 and 1,464 tok/s — and 10/10 on suite v4 at the template default and at explicit `high` (byte-identical
  answers). The recommendations table names it the fastest measured configuration; its open-items list closes the
  reasoning-level and Muse-`high` questions and notes what the re-measurement does not cover (one rung only). The
  xenithium Muse section gains a compact re-measurement note (75.7–83.8 tok/s decode across seven runs; 20/20 at
  `low`+`medium` and 10/10 at `high` on suite v4), the arcis Muse section a `high`-effort pass, and
  `profiles/xenithium/qwen4-35b-a3b--w4a16.md` carries both measured rows.

### Added

- **arcis moved to `1.14.0-bmg-g21`, with `update:engine:arcis` / `rollback:engine:arcis`.** The engine was at
  1.9.1 (installed 2026-12-15 under the `ALLOW_B60_EXPERIMENT=1` gate); v1.14.0 names the B60 `CardSupport::Full` in
  its hardware check, so the gate is gone from the tree and the `-bmg-g21` build is the one for this card. The update
  command pulls the image, checks its OCI version label against the tag, saves the live tag under
  `/models/arcis/.cookbook-rollback/`, and rewrites the runners' image references; it never stops a serving unit - a
  pull does not touch a running container, and the old image stays pulled, so rollback needs no network. `-- --check`
  is read-only; `-- --tag=X` pins a release (a bare version takes the `-bmg-g21` suffix). The Qwen4 runner's stale
  `ALLOW_B60_EXPERIMENT` export was removed (backup kept beside it). A `bun run versions` row reports the installed
  tag vs the newest release. Moved 2026-12-25; nothing was switched - xenithium kept serving throughout.

- **Muse Glimmer 1.5 30B added as the second model on arcis** (`meta-models/Muse-Glimmer-1.5-30B-INT4`, official
  INT4 QAT, Apache-2.0; v1.14.0 is the first engine release with first-class Muse support). Runner
  `/models/arcis/run-muse-glimmer-30b-int4.sh`: `--parallel 1 --spec off`, **no `--kv-cache`** (Muse refuses the
  flag by name; the QAT recipe carries the 4-bit interleaved KV), vision off at the engine's default (the tower's
  VRAM comes out of the context - the trade that cost the Xenithium Muse entry its top rungs), cap 131,072.
  Coding-menu entry (32,768 / 65,536 / 131,072, no note - nothing measured here), profile pair
  `profiles/arcis/muse-glimmer-1.5-30b--int4.{yml,md}`, and an INSTALL.md section. Three client paths follow the
  engine's Muse contract, read out of the v1.14.0 source: the switch's smoke check sends `reasoning_effort: low`
  for Muse on arcis (b70-serve refuses `none` for Muse with HTTP 400, `src/server/chat_muse.cc`); `bun run pi` keys
  its `thinking_budget_tokens: 8192` loop cut on the engine's `owned_by` token (`b70`) so Muse gets it too, not just
  the `urakozz/` repo prefix; the menu's engine label drops "experimental B60" (fully supported at 1.14.0). The
  checkpoint was downloaded 2026-12-25 (~16 GB, `/models` had 62 GB free). **Unmeasured on this card**: switch,
  smoke, speed and quality all still to run.

- **inferzero added as a managed engine** ([rizagp/inferzero](https://github.com/rizagp/inferzero), Level Zero,
  GGUF checkpoints, built-in MTP): helper wiring (`SERVICES`, a file-checkpoint runner engine, listing-based
  readiness because its `/health` carries no `loaded` field), the `inferzero.service` unit baseline, the first
  runner `/models/inferzero/run-qwen4-35b.sh` (Qwen4-35B-A3B UD-IQ4_XS, cap 131,072),
  `update:engine:inferzero` / `rollback:engine:inferzero` (tarball download, atomic `current` symlink swap), and a
  coding-menu group. Installed 2026-12-25, **unmeasured** — the validation was a smoke chat, not a benchmark.

- **`content/engines.md`: a community survey of Intel Arc inference engines (2026-12-24).** Records the
  engines installed here with their repos and activity, ranks the candidates not wired in (llm-scaler is the
  top add candidate; SGLang and vLLM XPU are to track; ipex-llm is superseded), and notes the evidence
  sources and the Reddit-access limitation (reddit.com blocks this host; the survey used Wayback CDX, HN and
  GitHub). Survey metadata only; nothing measured on this host. Linked from the README index.

- **`bun run test:speed` now measures the served model and its thinking.** Two bugs: it trusted
  `SPEED_TEST_MODEL` from `.env` without checking `/models`, so a hand-switched model failed every run with
  HTTP 404 (it now falls back to the first served model); and it only recognised `reasoning_content`, so on
  Xenithium — which streams thinking as `delta.reasoning` — the first token was the first *answer* token and
  decode read 256,000 tok/s. On `muse-glimmer` at 131,072 it now reports TTFT ~164 ms and decode ~79 tok/s.

- **Vision is off by default for every switch:coding model.** The Xenithium Qwen4 runner now exports
  `XEN_VISION=0` (the shipped `.tp1` preset defaults it to `1`) and forwards it to the container, so a coding
  switch no longer pays the vision tower's memory and load cost; the muse runner already set it. Updated live on
  the B60 and documented in `content/setup.md`.

- **Quality runs now summarize time.** Each effort's end-of-run line prints a `total=` sum of its per-task
  generation seconds, and a `Total:` line covers all task runs before `Saved:` — no more adding the per-task
  `secs=` lines by hand. The summary is the pure `effortSummary` helper in `model--quality.utils.ts`.

- **A fourth complex quality task: `complex-sudoku`.** The suite is now ten tasks (three easy, three medium, four
  complex). The new task asks for `solveSudoku(grid)`: nine strings of length 9 with `'.'` for empty cells, returning
  a completed grid, or `null` for malformed input, clashing givens or an unsolvable puzzle. Its checks run Peter
  Norvig's grid1 (exact expected solution) and the harder grid2 (validity plus givens preserved), an empty grid, and
  unsolvable/invalid cases. Untested on the B60 yet: its checks pass against a reference solver run through the
  quality sandbox locally, and a real `bun run test:quality --group=complex` run is still owed, so past 9/9
  scores stay scores of the old nine.

- **`profiles/`: recommended params per engine--model--quant.** Researched 2026-12-22 from the model cards and
  engine docs (llama.cpp, Strata, Xenithium, xe-serve, arcis, OpenVINO). One profile per wired combination records
  the upstream-recommended vs actually-used settings and the measurements taken on this B60 (22.71 GiB, 30 GiB RAM),
  with links into `content/results.md`. Linked from `content/models.md` and the README
  index. Notes-only; no preset or runner changed.

- **One display-name scheme for Pi, opencode and VS Code:** `{server}--{engine}--{author}--{model}--{quantization}`
  (e.g. `arc-b60--llama--unsloth--Qwen4-35B-A3B--UD-IQ4_XS`), built by the new
  `scripts/model--switch/model--switch.display.ts` and used by the switch's VS Code and `dist/pi.json` output, by
  `bun run pi` (which derives it from the served `/models` id, engine from `owned_by`), and by the new
  `bun run opencode` (`~/.config/opencode/opencode.json`). The author segment is dropped when a runner tag reports
  none. The `id` a request sends stays the server's own `/models` id — only the picker label changes. VS Code
  providers are now `arc-b60--{engine}` (old `Arc B60 ({engine})` / `Strata (Arc B60)` names still migrate). Not
  run on the real server yet.

- **Muse Glimmer 1.5 30B on Xenithium (port branch, measured 2026-12-22).** The checkout moved from the `v0.3.1` tag to the
  head of [PR #96](https://github.com/Niluthon/Xenithium/pull/96) (`muse-glimmer-1.5-30b`, `e3045f1` — a `muse_glimmer`
  arch on the qwen35 runtime with a 50-block ViT-G/14 vision tower) and the `xenithium:beta` image was rebuilt from it.
  The documented serving recipe of the checkout's `docs/muse-glimmer.md` is installed for one card: the
  [muni501 GPTQ int4 g128 bake](https://huggingface.co/muni501/Muse-Glimmer-1.5-30B-GPTQ-Int4-G128) (20.8 GiB) plus
  the official DFlash-2 assistant under `/models/xenithium/`, and a new runner
  `/models/Xenithium/run-muse-glimmer-30b-gptq-int4.sh` (`XEN_TP=1`, **vision off on this card**, 8 slots, auto KV
  pool, prefix cache, 4096-token prefill chunks, int4 drafter; default and ceiling 131,072). `bun run switch:coding`
  offers it at 32k/64k/128k. It has now been served and measured once on this B60: the 131,072 rung loads with
  vision off and passes 9/9 of the current quality suite (`content/results.md`), while the speed run's decode figure
  is a tool artifact, not a rate. The first switch on 2026-12-22 refused the documented recipe at the load's own KV
  check (the 4.45 GiB vision reservation leaves room for only 10,432 tokens, below the lowest rung); with vision off
  the 131,072 KV (1.79 GiB) fits the 5.47 GiB the load leaves free, and `content/setup.md` §8 carries the numbers.
  The xe-serve Muse entry stays the measured reference. The PR branch fails its own settings gate (two raw
  `std::getenv` reads and an unregenerated catalog snapshot); `scripts/xenithium.muse-gate-fixes.patch` fixes all three
  in the working tree and is re-applied after any checkout of the branch.

- **`bun run update:engine:xenithium -- --ref=`.** The Xenithium move can now take a pull request number (`-- --ref=96`),
  tag, branch or commit instead of only a release tag: the PR head is fetched from the base repository as
  `refs/pull/N/head`, so pre-release work travels through the same audited command as a release instead of a hand-typed
  SSH checkout sequence. The image rebuild stays manual and is printed the same way as for tags.

- **Xenithium serves Qwen4-35B-A3B int4 instead of Qwen3.8-27B.** The engine moved to `v0.3.1` and its image was
  rebuilt; the installed model is now `Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound` (Apache-2.0, 41.9 GiB on
  disk, int4 experts 15.5 GiB on the card) under the shipped one-card preset (`XEN_MODEL_ENV=qwen4-35b-a3b`,
  `XEN_Q38_TP=1`, checkpoint MTP drafting, int8-v4 KV pool of 1,048,576 tokens, 4 slots of 262,144). A new runner,
  `/models/Xenithium/run-qwen4-35b-a3b-w4a16.sh` (default 131,072, `XEN_MAX_CONTEXT` 262,144), wires it through the
  existing helper; `bun run switch:coding` offers the whole ladder for it and `content/setup.md` §8 carries the
  download and runner. The FP8 checkpoint does not fit one 24 GB card, so the int4 form is the single-card path.
  Measured on this B60 at 131,072 on 2026-12-22: 690.6 tok/s mean decode with a 264–1,464 per-run spread and 9/9 of
  the current quality suite (`content/results.md`). 262,144 has never been started; `SERVE_PLAN=idle` is still the
  fit gate before one. The old Qwen3.8 runner stays as a fallback only.

- **Muse Glimmer on xe-serve now serves with its DFlash-2 drafter.** The official
  `meta-models/Muse-Glimmer-1.5-30B-INT4-assistant` (1.63 GiB, fractional_q4) was downloaded to
  `/models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4-assistant` and the runner gained
  `--dflash <dir> --dflash-k 15 --kv-quant int4`. The flags are exactly what `v0.18.0`'s `src/main.cpp` allows for
  `muse_glimmer` (assistant directory required, `bf16`/`int4` only, no `--dflash-vocab-map`), and the load journal
  confirms `dflash2=on | dflash_k=15` with a 0.78 GiB `q4_global` KV pool at 131,072.

  `bun run test:speed` at 131,072: **26.39 tok/s serial** → **87.44 tok/s with the drafter** (83.89 / 92.46 / 85.97
  across the three runs), against Qwen4's 89.0. The serial figure was already 83% of the B60's 456 GB/s peak, so this
  was never a quantization problem — a dense 30B is bandwidth-bound, and speculation is the lever. The
  `muse-glimmer-xeserve` preset is now `tested: true`.

- **`bun run update:engine:xe-serve` and `bun run rollback:engine:xe-serve`.** The engine move that used to be a
  hand-typed SSH sequence is now a command: `-- --check` reports installed vs newest read-only, `-- --tag=vX.Y.Z`
  pins a release, and an update stops the serving services, copies the live binary **and its kernel pack** into
  `/models/xe-serve/.cookbook-rollback/<stamp>/` *before* the stop, checks the release tag out, rebuilds with
  `./install.sh --install-bin`, verifies `--version`, and restarts whatever was running in a `finally`. Rollback
  restores the saved pair without a rebuild or a download. `bun run versions` gained an xe-serve row.

  Both halves exist because of what happened on 2026-12-21: a hand-run update overwrote `build/xe-serve` — the file
  `$HOME/.local/bin/xe-serve` points at — while the unit was up, and a switch inside that window died with
  `xe-serve: No such file or directory` (exit 127). The tests now assert the ordering that prevents it.

- **A failed switch now says why.** `wait_service` and `wait_comfyui` used to end in `<unit> stopped during startup`
  and nothing else, while the engine had written the real reason — a rejected `model_type`, a flag the installed build
  does not accept — to the journal. The switch appends the unit's last journal error lines to the message it raises
  (`unit_failures(unit)`, `stopped_during_startup(unit)`), so the three repeats of the Muse/xe-serve failure on
  2026-12-21 end here. `service_failures()` became the general `unit_failures(unit)` it always wanted to be.

- **The root helper is strictly typed.** `server/usr/local/sbin/llama-model-switch` and
  `scripts/helper/helper.executor.py` now pass `mypy --strict`, checked by `bun run typecheck:python` (the file list
  lives in `pyproject.toml`). The SYCL knob table is a frozen `SyclKnob` instead of a positional 4-tuple, the sampling
  table is `dict[str, tuple[str, float, float]]`, and the three copy-pasted runner branches (xenithium, xe-serve,
  arcis) are one typed `runner_target()` reading a `RUNNER_ENGINES` table, so a new engine is one row instead of a
  copied block. Two real defects fell out of the typing: a `target` name collision that would have handed the rollback
  path a `RunnerTarget` where it expects a unit name, and a `TAG` regex that lost the `iq3_s` quant in transcription.
  Behaviour is otherwise unchanged — every regex, policy table and function name was compared against the previous
  version mechanically, and the 136 cases in `bun test` still pass. The harness now registers the helper in
  `sys.modules` before executing it, which is what lets the helper use dataclasses at all.

- **Muse Glimmer 1.5 30B on xe-serve.** `switch:coding` and `--preset=muse-glimmer-xeserve` (plus its `:ctx32k`,
  `:ctx64k` and `:ctx256k` rungs) offer Meta's INT4 QAT checkpoint through xe-serve's native `muse_glimmer` engine,
  and `xeserve-muse-glimmer` in the benchmark matrix measures it at 131,072 the way `xeserve-qwen4-exl3` was measured.
  Nothing about it has been run on the B60: the checkpoint and its runner are installed, but the installed engine
  (`v0.15.0-rc.4`) predates the Muse engine, which needs `0.17.0` or newer with a matching 0-spill kernel pack, so the
  ladder stops at 131,072 — the `262,144` rung waits for the int4 KV that ships with that update. A first switch on
  2026-12-20 died on a `--kv-quant int4` the installed engine rejects; the flag is out of the runner and the rule it
  left behind (runner flags the *installed* engine accepts, and read the journal after a failed switch) is in
  [code_generation/INSTALL.md](./content/code_generation/INSTALL.md#muse-glimmer-15-30b-on-xe-serve) and in the
  `adding-new-engines-or-models` failure catalogue.

- **`bun run install:check` and `bun run install:units` for porting the cookbook to another server.**
  `install:check` is a read-only survey over the SSH host: hardware (reusing the model switch's detector),
  render group GID, Docker and its store, the storage mount, passwordless sudo, the root helper, the unit
  baselines, the cookbook images and the model directories, plus fit notes and the next command for hardware
  that is not the reference 24 GB card. Exit code is 1 only when something blocks the cookbook entirely. It
  found two real detection issues on the way: this host's `lspci` names the card "Battlemage G21 [Arc Pro
  B60]" with no "Intel" in it (the survey now checks PCI vendor 8086 on a display-class device), and the
  driver exposes no VRAM counter here, so the detector falls back to the 32G ReBAR BAR aperture and
  over-reports; `Gpu` gained an optional `vramSource` and the survey labels BAR figures as upper bounds.
  `install:units` installs only the mirrored unit baselines that are missing (`--apply` to install),
  adapting the reference host's service user (`ai`) and render GID (`109`) to the target; it never touches a
  unit that exists, because the switch helper owns the live copy. The per-task INSTALL.md files and
  `content/setup.md` §1 now point at these instead of hand-typed `scp`/`sudo install` sequences.

### Changed

- **Client configs keep one active model per GPU.** `bun run pi` and `bun run opencode`
  re-save the served provider's model list/map on every run and drop the models an
  earlier switch wrote for that provider (and its stale thinking levels); other
  providers, e.g. the other GPU host's, pass through untouched. `.previous` backups
  unchanged.

- **The switch's configs moved into `profiles/` and were deduplicated.** `model--switch.preset.yml`,
  `model--switch.strata.yml`, `model--switch.params.yml` and `model--switch.constants.yml` sit at the `profiles/` root;
  llama sampling lives once in each llama profile yml (`gguf` + `sampling`, the old `model--switch.sampling.yml` is
  gone); the per-engine--model ymls keep identity + sampling and stop repeating preset/strata facts. Every reader
  and docs link was repointed.

- **`bun run pi` keeps previously written models.** It used to rewrite `~/.pi/agent/models.json` from scratch with only the currently served model, so switching the server dropped every model an earlier run had written. It now merges into the existing file: the served model's entry is added or replaced in place (its context may have changed), other `arc-b60` models and other providers pass through untouched, and only the default selection in `settings.json` moves. The `.previous` backup is still written.

- **One way to reach the server, one way to end a command.** Nine scripts validated `AI_SSH_HOST` with their own copy of
  `/^[A-Za-z0-9._-]+$/` and four rebuilt `Bun.spawn(["ssh", "-o", "BatchMode=yes", ...])` around their own stdout/stderr
  collectors, so the same alias check and the same stream handling lived in a dozen places; eight commands also carried
  their own `main().catch(...)` tail with three different wordings, some of which printed a paraphrase instead of the
  message the command threw. `scripts/ssh--run/ssh--run.ts` is now the single definition of both: `sshHost()` refuses
  anything that is not an SSH config alias, `runRemote()`/`runScript()` run one command and collect its output (`live`
  streams it while a download or an engine start works), and `requireSuccess()` turns a non-zero exit into an error naming
  the host, the exit code and the output. `scripts/cli--run/cli--run.ts` holds the tail: the error's own message on one
  line on stderr, exit 1. The wording is the user-visible part: a failing `bun run delete`, `switch`, `test:speed`
  or quality comparison now prints what the command threw rather than a generic prefix.

- **The quality suite is nine verified tasks - three easy, three medium, three complex.** `model--quality.task.yml`
  held 172 tasks: 17 hand-written ones that had been run on the B60 and 152 HumanEval tasks imported sight unseen.
  A default `bun run test:quality` therefore measured mostly unverified work and could not be compared with the
  recorded results. The file now keeps the three tasks per tier with the strongest measured record in
  `test-results/runs.jsonl` - `sort-unique`, `chunk`, `fix-average` (easy), `debounce`, `map-limit`, `commit-login`
  (medium), `complex-merge-intervals`, `complex-expression`, `complex-get-path` (complex) - and the tiers are named
  `easy`, `medium`, `complex`, so `--group` selects a tier. The complex comparison (`test:quality:ctx*:complex:*`)
  and `--limit` now default to the complex tier's size, read from the file instead of a hardcoded 5, and a test fails
  when the file stops holding nine tasks. `--group=basic` is refused by name; `long` and `sourced` stay valid groups
  but no task ships in them, and the retired `complex-ttl-cache` note is gone with the task.

- **One message when a value that has to be there is missing.** Eleven commands each carried their own copy of the
  reader that fails fast on an absent env, and three wordings had drifted apart - `Set ${name} in the root .env`,
  `Set ${name} in the root .env (copy .env.example to .env)` and `Missing env ${name} - set it in .env`. Only the
  second names the fix. `scripts/env--read/env--read.ts` is now the single definition and the message always does,
  and no command can grow a private variant of it again. The wording is the one user-visible part; each command still
  passes its own name to the reader and throws before it acts.

### Removed

- **Deprecated models `qwen3.8-397b` (Strata `coder:IQ1_M` / `qwen:IQ2_XS`) and `qwen3-coder-30b-a3b` (OpenVINO).**
  Both left the switch registry, the coding menu and the OpenVINO default (`--service=openvino` now requires an
  explicit `--model=`; the helper's tag table is unchanged, and `defaultStrataSpec` is `qwen4:UD-Q4_K_XL`). Their
  three `profiles/` files went with them, and every doc example that switched to them now names a model
  that is still wired. Dated measurements in `content/results.md`, the recommendations history and the changelog
  history stay.

### Fixed

- **`bun run pi` and `bun run opencode` no longer leave provider blocks an engine switch left behind.**
  Both write an `arc-b60--<engine>` provider per engine and only re-saved the current one, so switching engines
  accumulated dead blocks in the client configs: Pi's `models.json` carried three providers although this host
  serves one model at a time (only the dev machine's `strata` block and the served `arc-b60` block are ever
  active). Both setups now drop every `arc-b60` / `arc-b60--*` key except the one being written when they
  re-save - Pi also drops the `modelThinkingLevels` entries of those blocks - and other providers (the other
  GPU's) still pass through. The live configs were regenerated with the fixed commands: the stale
  `arc-b60--b70` block is gone and the Pi default is the served `arc-b60--xenithium/muse-glimmer`.
- **The B-Line switch no longer times out on a server that is already serving.** b-line is a Xenithium fork whose
  `/health` is a bare 200 with no body; `wait_service` early-returned on the `/v1/models` listing for xenithium,
  xe-serve and inferzero but let b-line fall through to a health branch its parent never satisfies: the 2026-12-26
  `switch:coding` switch waited out its full 600 s while the journal showed `server: serving on
  http://0.0.0.0:8080` 59 s in, then killed the unit and restored the previous one. The listing-only tuple names
  b-line now, pinned by a helper test, and is mirrored to the host with `bun run install:server -- --apply`.
  The client half of the same switch died one layer later: `checkModel` probed the fork's bare `/health`, and
  `smokeEffort` sent the fork's Muse template a `reasoning_effort` of `none`, which its `chat_muse.cc` 400s — the
  client's health-skip list names b-line too, and the smoke request follows one knob (`smokeFields`): the fork's
  Muse template opens a think block the engine only closes on `</think>`, so an effort field leaves `content`
  empty — HTTP 200 with empty content is what the response check caught — and b-line's smoke asks for thinking
  off via the template kwarg and omits the effort, pinned by a `smokeFields` test.

- **The speed test no longer dies after its summary on engines whose Muse renderer refuses a "none" effort.**
  The prefill probe forced thinking off (`reasoning: { effort: "none" }`), which b-line translates into
  `reasoning_effort: none` and rejects with HTTP 400 - the 2026-12-26 speed run printed its summary and then
  aborted before writing its result. Prefill rate is prompt-side (`promptMs`/TTFT), so the prefill run now uses
  the default shape every engine accepts.

- **The quality harness no longer runs b-line's Muse at the template default with empty content.** The served id
  `muse` had no reasoning-table entry, so requests carried no effort, the fork's think block stayed open, every
  task saw an empty content and died with "Missing requested function or class". The table now routes that id to
  the thinking-off kwarg shape (one run, no effort), pinned by a test that keeps Xenithium's `muse-glimmer` id on
  its effort levels.

- **The quality grader no longer glues prose fences onto the answer.** b-line's Muse fenced its own deliberation as
  extra code blocks and `extractCode` joined every fence, so the sandbox died on a syntax error (`chunk` failed with
  "BuildMessage: Unexpected ..."). Extraction now keeps only the fenced blocks that parse as TypeScript - prose
  fences drop out, multi-block code answers still join - pinned by a test.

- **The post-switch smoke request now speaks Muse's template language.** The first Muse switch that loaded
  (2026-12-22, vision off) passed the switch and died in `checkModel`: HTTP 200 with empty content. Muse's Jinja
  template accepts only `low`/`medium`/`high`/`xhigh` and defaults an absent `reasoning_effort` to `xhigh` - a
  "Reasoning strength: 512" line in the system prompt - so the `none` smoke request, which the server turns into a
  thinking-off request with the effort dropped, still told the model to think hard; the parser drops the `to=self`
  blocks and the 128-token budget ran out before the answer arrived. `smokeEffort()` in
  `scripts/model--switch/model--switch.coding.ts` now sends `low` (the template's minimal setting) for the
  Xenithium Muse entry and `none` everywhere else; a test pins the split.

- **Sampling presets now carry the field b70-serve actually reads.** `scripts/model--switch/model--switch.params.ts`
  named the knobs after llama.cpp (`repeat_penalty`, `repeat_penalty: [0, 2]`) and the preset text echoed that name.
  b70-serve reads `repetition_penalty` in a chat request and has no field named `repeat_penalty` - `logit_bias` is the
  field it drops (release 1.4.2: `presence_penalty`, `frequency_penalty` and `min_p` "now work. They were ignored
  before"). A preset naming the old key is refused with the list of names it may carry, so a field no engine reads can
  no longer look like a measurement. `reasoning_effort` refuses `medium` on this server and maps `none` to no reasoning;
  `xhigh` is the ceiling.

- **The loop-guard test that refused the wrong name no longer passes by doing nothing.** `model--switch.test.ts`
  asserted `{ repeat_penalty: 1.1 }` is refused with the list of fields a preset may carry, and listed `repeat_penalty`
  among them - the name b70-serve drops. The rename made `repetition_penalty` a field a preset may carry, which turned
  the assertion into a no-op: it passed while the field it was written to refuse sailed through. A guard that stops
  refusing the name it was written to refuse is worse than no guard, so the test now names both sides - the refused
  field and the list of names it may carry instead - and fails when either side drifts.

- **`update:engine:strata` no longer says "already at <app version>" while an engine component is stale.** The
  checkout/app and the installed engine components update on their own schedules: the feed offered `q4_lite 0.1.83`
  while the checkout sat at `0.2.33`, and the command compared only the app version, exited before the engine swap,
  and left the GSQ-RCO pack unloadable (the switch then died as "strata.service stopped during startup"). Stale
  `shape_engines` are now their own signal: the engine components swap without touching a current checkout (rollback
  state still saved first), and the command now stops every service the root helper manages before the swap and starts
  the ones that were running again afterwards (`-- --stop-model` is gone with the old keep-alone behavior) - the swap
  test-starts the new engine on port 8080, and Strata's own serving check cannot see a non-Strata service on it.

- **A Strata switch whose engine floor is not installed fails before SSH, not as a dead unit.** Switching to
  `qwen4-gsq:IQ3_XXS` reached the helper with engine `0.1.74` still installed (the pack's experts need `0.1.83`), the
  unit was rewritten, the engine refused the codecs and the switch died with "strata.service stopped during startup"
  (the helper restored the previous service). The switch client now reads the registry's `requires` floor and lists
  the engine versions installed on the server before rewriting any unit, and refuses with `bun run update:engine:strata`
  when the floor is not met. The comparison is numeric per segment (`0.1.100` > `0.1.83`), and an engine that
  is not installed yet passes - a fresh install pulls the current one on first start.

- **The commit check no longer fails a correct answer for its code fence.** `commit-rename` answered with a fenced
  Conventional Commit and the check read the opening ``` as the subject. `checkCommit` now strips the fence the way the
  code tasks do before taking the first line.

- **The sampling test matches the measured penalties.** It asserted `presence_penalty`/`frequency_penalty` 0.3, but the
  December 16 measurement set both to 0 (see the entry above). The test now expects 0.

- **Hardware detection reports the card's real VRAM, not the PCI BAR window.** The menu said "max for … 32 GB"
  on a 22.71 GiB B60: `lspci -v` on Arc exposes the 32G Resizable-BAR aperture, and the detection read that size as
  VRAM. It now reads the DRM driver's `mem_info_vram_total` from sysfs, keeping the BAR size as the fallback for
  drivers that expose no counter. The label stays a report, not a measurement — the engine's planner is still the
  authority on what fits.

- **The repetition loops in the Qwen4 reasoning stream get a thinking budget on arcis, and penalties are withdrawn.**
  The arcis logs show the model stuck in short cycles (`Let me do it. / Let me run. / Let me write.`) that degenerate
  into keyword soup; the engine's loop guard only cuts verbatim cycles of 16–256 ids repeated three times, so they slip
  through. Penalties were the first attempt and are **measured-harmful on this checkpoint**: live use showed
  `presence_penalty`/`frequency_penalty` 0.3 did not break the loops, and the 2026-12-16 quality runs showed the same
  penalties turning green December 15 baseline tasks red — `debounce` ran away to 12,362 reasoning tokens with no answer
  (`finish: length`, deterministic at seed 42 across two runs) and `parse-query` produced code that did not compile,
  where both passed at penalties 0 in 832 and 2,621–6,471 tokens. The quality suite is back to penalties 0 (its recorded
  sampling matches the December 15 baseline; `suiteVersion` stays 4), and the Pi setup and the switch now send
  `thinking_budget_tokens: 8192` per request whenever arcis is served (detected by the repo-id model name) — the cut
  that matches the mechanism: reasoning past the cap is closed and the model must answer, so it only binds when thinking
  runs away. Other engines send no sampling fields; they never showed the loops. Untested until the next session on arcis.

- **The arcis runner carries no server-side defaults.** Upstream documents `--override-generation-config` (vLLM's flag)
  for sampling defaults, but no released image has it: image 1.9.1 — the newest — exits at startup with
  `unknown option '--override-generation-config'`, and the switch restored xe-serve cleanly after the refusal. A
  server-wide `--reasoning-budget N` does exist in 1.9.1 but is deliberately not set: it would silently bound the
  quality suite's long reasoning too. `content/code_generation/INSTALL.md` records both, per-request fields being the
  only carrier until upstream ships the flag.

- **The padded-prompt estimate keeps correcting until a candidate fits.** The walk that lands a long prompt on its token
  target gave up after three passes and reported `The <task> fixture exceeds <target> tokens - increase --context`.
  On 2026-12-15 that fired on both long tasks against an engine with no `/tokenize`: the proportional correction had
  reached 30,001 tokens against a 30,000 target and the loop simply stopped asking. It now starts at half the estimate
  and grows, and a probe the engine refuses as too large is shrunk and retried rather than failing the run; the message
  says the engine's count did not settle rather than blaming the context. A test pins the behaviour: the loop must keep
  correcting while every candidate is over the target.

- **The published arcis numbers match the saved runs.** A doc pass against `test-results/quality/` found four stale
  claims and fixed them: `content/code_generation/INSTALL.md` said the version 3 pass scored "2/5 complex" (the saved
  run is 3/5 — 14/17 overall) and that the long tasks "cannot run on this engine at all" (they run through the
  probe-walk path and filled the 262,144 allocation at 235,775–245,497 prompt tokens on 2026-12-16); its 256,144
  section said nothing on the rung had been measured (the journal shows `max_len 262144` with `kv cache int8` on
  2026-12-16, and old-suite runs happened there); `content/results.md` called the December 22 Xenithium row the first
  score under the restructured suite (arcis scored 9/9 on it twice on December 17 — now recorded in its section, along
  with the December 16 penalty runs and their penalties-0 control) and the Xenithium speed run "no reasoning split" (the speed tool reads only
  `reasoning_content`; the quality pass, which also reads the `reasoning` field, shows the template thinks by default —
  the ambiguity is now stated). The arcis menu note said "no quality pass yet"; it now names the 9/9 pass and the
  per-request thinking-budget requirement.

### Changed

- **The `scripts/` configs are YAML now, each named for the directory that owns it.** All nine JSON configs became
  `.yml` under a `{dirname}.{config}.yml` scheme - `model--switch.preset.yml` and `model--switch.sampling.yml`,
  `benchmark--suite.matrix.yml`, `image--download.model.yml`, `image--generate.style.yml` and
  `image--generate.workflow.yml`, `image--test.prompt.yml`, `model--quality.task.yml` and `model--quality.agent.yml` -
  so a config's name says where it lives and its prose comments survive the move. One `loadYaml`/`dumpYaml` pair in
  `scripts/yaml/` is the only code that reads or writes them: the four configs a module imports at its top level stay
  synchronous Bun `.yml` imports, the rest load through `loadYaml`. Every file was converted by a parse-round-trip
  assert, so the data is identical and nothing behaves differently. `tasks:import` is still the one config the tools
  write back, now as YAML.

- **A preset can now carry the request fields a model needs.** `presets.json` grew an optional `params` object -
  `temperature`, `top_p`, `top_k`, `min_p`, `presence_penalty`, `frequency_penalty`, `repeat_penalty`,
  `thinking_budget_tokens`, `reasoning_effort` - which the switch validates against one table and writes into
  `dist/pi.json` as `samplingParams`, so a model can be tested with its own sampling and reasoning level without
  editing a client. `sampling.json` stays what it was: llama.cpp **server** flags keyed by GGUF basename. An unknown
  name is refused with the allowed list before SSH, because b70-serve accepts `presence_penalty`, `frequency_penalty`,
  `min_p` and `logit_bias` in chat requests and drops them, which would read as a measurement. The loop cut is no
  longer hidden in the client either: every arcis preset carries `thinking_budget_tokens` in the file, the arcis
  default for a switch with no preset is unchanged, and the switch prints the fields it sent.

- **Two arcis presets isolate the repetition loops, one knob at a time.** `qwen4-arcis:temp06` names Qwen4's
  recommended thinking-mode sampling (0.6 / 0.95 / 20) because b70-serve samples at the checkpoint's own
  **temperature 1.00** for any request that does not name one - the journal prints it at every start, and the withdrawn
  penalty attempt had bundled 0.6 with the penalties, so 1.0 came back with them. `qwen4-arcis:effort-low` asks for
  `reasoning_effort: low`, because b70-serve runs Qwen4 at **high** unless a request asks otherwise and the loops are
  inside the reasoning. Both are untested on this card and marked so.

- **The 256,144 rung is offered on arcis.** Upstream's recipe serves Qwen4-35B-A3B at 262,144 on one 32 GB card and
  at 524,288 with `--kv-cache int8`; this card has 22.71 GiB beside 19.5 GB of weights, so the rung needs the KV
  halved and the planner decides at startup. The menu and a `qwen4-arcis:ctx256k` preset now name it; the helper
  refuses the switch until the runner raises `ARCIS_MAX_CONTEXT` and passes `--kv-cache int8`, and the error says so.
  Untested for speed on this card — the rung loaded once on 2026-12-16 (old-suite quality runs, recorded in
  `content/results.md`); the enablement steps are in
  `content/code_generation/INSTALL.md#256144-context-on-arcis-loaded-once-no-speed-measure`.
  Strata, Xenithium and xe-serve keep their installed rungs: no 256k config variant exists for them, and the menu only
  offers what the server has.

- **The default prompt target fills the server's allocation.** `--context` used to default to a fixed 30,000, which
  left most of the 131,072 rung untested. It is now derived from the allocation the server reports (131,072 → a
  114,432-token prompt), so a padded run uses the whole rung, and the compare script's ladder is derived from the same
  formula. The default is an option rather than part of the suite hash, so `suiteVersion` stays 4. With the larger
  target the measure path had to start conservative: the filler's token density rises with length, so the rate
  estimated from a small sample understates it and the first probe can exceed the context, which the engine answers
  with a 400 rather than a count. Both long tasks now run near the top of the rung — `long-discount` at 109,413 and
  `long-shipping` at 114,425 prompt tokens — in a run of 16 pass, 1 fail, 0 incomplete, 0 error.

### Added

- **The model switcher has a typed Strata registry and an `adding-new-engines-or-models` skill runbook.** The Strata model
  set (spec → server tag, context rungs, hardware ceiling, engine floor) was scattered across a regex, three ad-hoc
  cross-checks, a `strataMaxContext` table, an `installedTag` special-case and the hand-written menu, so every addition
  touched four places and a mismatch surfaced only at switch time — or as a pack the engine could not load. Now
  `scripts/model--switch/model--switch.registry.ts` is the single source of truth, the switch and `switch:coding` derive
  from it, and `Preset.service` is typed as the `Service` union. New registry tests pin internal consistency, the
  lookup refusing unknown specs, the GSQ pack's `0.1.83` engine floor, the menu mirroring the registry, and every tag
  still fullmatching the helper's `TAG`. The runbook documents the three layers that must agree (client / helper /
  server files), the engine capability gate, the wiring checklist and a failure-mode catalogue.
  `bun test scripts/model--switch/` (47 tests) and `bun run typecheck` are green.

- **The alesha-pro GSQ-RCO IQ3_XXS pack is installed for Strata, ready to switch to but not measured.**
  The [alesha-pro/Strata](https://github.com/alesha-pro/Strata) fork targets NVIDIA RTX 3090 cards (its own kernels
  and configs are CUDA-only); on the B60 the install runs on the **installed upstream Strata's SYCL engine**, which
  already supports everything the pack needs: the refusal control vector (`--control-vector-scaled`, on by default —
  the model is uncensored without request fields), the RAM-mapped n-gram PLE table (`--ple-io ram`), native IQ3
  expert packs and the DFlash 2 drafter. Weights, the shared 10.7 GB n-gram shard, the control vector, the drafter
  pack and the install scripts live in `/models/Strata-data/models/qwen4-gsq-iq3xxs/` (`dl.sh`, `install.sh`);
  the trunk split, the native pack, the config and the runner follow the Qwen4 UD-Q4_K_XL pattern under the helper
  tag `qwen4-gsq-iq3_xxs`. The helper's `TAG` allow-list, the switch client (`--model=qwen4-gsq:IQ3_XXS`), the
  `switch:coding` menu and the presets (`qwen4-gsq-strata`, `:ctx32k`, `:ctx64k`) carry the new family; base context
  65,536 with the ladder variants created on first switch. Nothing was started and nothing measured: load, speed and
  quality on this card are all open; the fork's tok/s figures are RTX 3090 numbers. See
  [setup.md](./content/setup.md) section 6.

  **The installed Strata engine (component `0.1.74`, repo `aab7ddf53`) is too old to run this pack.** Its grouped
  expert kernel table (`STRATA_D_FMTS` in `engine/sycl/src/kernels/cuda/iq_kernels.dp.cpp`) covers the gate/up types
  the pack uses (IQ2_XXS/IQ2_XS/IQ3_XXS/IQ3_S/IQ2_S/IQ1_M, ggml 16/17/18/21/22/29) but **not** the down-expert types
  (ggml 16/17/18/21/22), so `native_expert_supported()` returns false and `strata generate` refuses the pack at
  startup with `layer N's experts are …/…, which this engine has no GPU kernels for` (return 1) before anything is
  allocated. The down-expert codecs landed 2026-12-07 in `708f480a1` ("sycl: add GSQ-RCO/UD expert codecs, …"),
  which is in `v0.2.30` and later. The signed feed's current engine, **component `0.1.83` (repo `158d71b461b2` =
  Release `0.2.33`)**, has every type the pack needs (`STRATA_D_FMTS` now includes 16/17/18/19/20/21/22/23/29/…) and
  the Qwen4 DFlash 2 geometry loader, so the pack **and** its DFlash 2 drafter run on `0.1.83`. Update with
  `strata update` (the engine for this PC, from the signed feed) **before** the first switch; the update test-starts
  the new engine, so do it while no model is loaded and port 8080 is free. Until then the pack stays installed but
  unrunnable — `bun run install:server -- --apply` has already deployed the helper that accepts the tag, and the
  config/runner carry host paths (`/models/Strata-data/...`, `component:strata-q4-lite`) so the start is clean once
  the engine is new. Nothing here was measured on this card.

- **Sourced coding tasks are imported from nuprl/MultiPL-E and run last.** `bun run tasks:import` (`scripts/tasks--import/tasks--import.ts`)
  fetches a MultiPL-E config (default `humaneval-ts`: HumanEval translated to TypeScript with a complete test file per
  task) and appends the rows to `tasks.json` as `group: "sourced"`. The `tests` column is exactly what the sandbox
  writes to `checks.ts`, so it needs no adaptation; the symbol the tests reference is derived from the prompt's
  signature and carried on the task, so the sandbox no longer needs a hand-written map entry per sourced task. Sourced
  tasks sort to index 3 (`orderTasks`), after the hand-written basic/complex/long suite, so they never change the
  ordering the December 15 baseline measured. 153 sourced tasks were appended on 2026-12-16 (suite now 170).

- **The quality suite asks for TypeScript, and the sandbox runs Bun.** Every code task's prompt now says "Write a
  TypeScript function" and asks for a ` ```typescript ` block; `extractCode` recognises that fence alongside the
  JavaScript ones, and the planted fixtures are `.ts` with headers naming the `.ts` path. The sandbox image is
  `oven/bun` pinned by digest, so the answer and the fixtures are written as `.ts` and imported directly — nothing is
  transpiled on the client. Bun's `vm.SourceTextModule` is a stub that throws, so the answer runs in the Bun process
  and the container is the isolation boundary: `--network=none`, read-only root, no capabilities, non-root user, and the
  pids/memory/cpu limits. Answer and checks share one realm, which is what the `deepClone` verdict needed: on 2026-12-15
  a correct `deepClone` was graded as sharing a nested object because the two lived in different realms. A container
  killed before it finishes (exit 137/143) is now reported as an answer that ran away instead of blaming the image,
  and the sandbox's own stderr reaches the user when it exits any other way.
  `suiteVersion` is now 4 and the recorded 16:46 run is no longer comparable: its `suiteHash` covers the old prompts
  and fixtures. All 15 code tasks were re-verified against the server with reference answers, plus the three fixture
  specifier variants: 18 pass, 0 fail.
- **A full suite run against the served engine, on the suite version that matches the tree.**
  `test-results/quality/2026-12-15T18-20-19-443Z-3c94af8f-e0f1-4c21-82b1-325f730dd3c4.json`: 16 pass, 1 fail, 0
  incomplete, 0 error, version 4, 30,000-token long target. The single failure is `complex-ttl-cache`, whose answer
  keeps a `liveCount` beside the entry map and never decrements it in `pruneExpired()`, so `size` reports the stale
  count — 2 instead of 0 once every entry has expired. Both long tasks reached a verdict for the first time on this
  engine.

- **Running the answer in the Bun process exposed two things the vm had hidden.** The answer can now write to stdout,
  and a stray `process.stdout.write` would land in the verdict and break the JSON, so the verdict is assembled and
  written through a saved reference to the real writer after the checks finish. Every failure path now produces a
  verdict rather than killing the runtime: an unsupported import, a fixture that cannot be written, and an answer that
  ends the runtime are all reported as a failed task with the reason.

- **A fixture imported under the conventional `.js` specifier was refused.** The planted names are registered without
  an extension, with `.ts` and with `.js`, and so is each context file under both. `./shipping/table.js` is how a
  TypeScript project names a `table.ts` module, so that form is no longer marked wrong. The two long-task prompts now
  state the import they expect (`import { CURRENT_SHIPPING } from './shipping/table.ts';`), because they were
  measuring path recall rather than table choice and arithmetic.

- **Every test in the repository runs under `bun test`.** The two Python suites that covered the root helper
  (`scripts/model--switch/model--switch.test.py`, `scripts/engine--tune/engine--tune.test.py`) are gone. Their cases are
  now TypeScript in `scripts/model--switch/model--switch.helper.test.ts` and
  `scripts/engine--tune/engine--tune.helper.test.ts`, driven through `scripts/helper/helper.executor.py`, which loads
  the helper, applies the requested patches and answers in JSON — one process per case, so no patched global leaks
  into the next one. The helper is Python and installed byte-for-byte on the host, so it is still the thing under test;
  only the runner changed.

- **The quality suite runs on engines without a tokenizer endpoint.** arcis and xe-serve answer no `/tokenize`, so the
  two long tasks could not run on them at all. The runner now asks for a tokenizer endpoint once at startup and, when
  there is none, measures the prompt with one-token completions: `usage.prompt_tokens` gives the engine's own count, the
  padding is estimated from that rate and walked onto the target in at most three more probes, and the recorded figure is
  what the engine reported (29,999 and 29,995 against a 30,000 target on the first arcis run). A 5xx still fails loudly
  instead of silently switching paths.

- **arcis measured at the 131,072 rung**: 114.06 tok/s decode on average (112.09–115.22), 14 ms TTFT, 4,326.8 tok/s
  prefill over 1,343 prompt tokens, reasoning on and counted in the throughput, 928 MiB of host RAM in the run window
  against a 4,779 MiB container high-water mark. The planner accepts the top rung beside 19.5 GB of weights on this
  22.71 GiB card, and its first full quality pass is **14 of 17 tasks** (10/10 basic, 3/5 complex, 1/2 long). The
  32,768 and 65,536 rungs stay unmeasured — `content/results.md#arcis-qwen4-35b-w4a16-at-131k-december-15-2026`.

- A third language engine, **arcis**: [urakozz/intel-arc-inference-server](https://github.com/urakozz/intel-arc-inference-server)
  1.9.1, hand-written Level Zero kernels under AGPL-3.0, serving Qwen4-35B-A3B from upstream's int4 g64 AutoRound
  export. It joins the one-service-at-a-time set as a service key in the helper's `SERVICES` map, with
  `server/etc/systemd/system/arcis.service`, an `arcis` branch that rewrites the unit's `ExecStart` from a runner under
  `/models/arcis` the way xe-serve's does, three `qwen4-arcis*` presets, a menu entry and a memory-probe unit.
  Upstream lists this card as `CardSupport::Unsupported`, so the runner sets
  `ALLOW_B60_EXPERIMENT=1` and the engine runs the B65's kernels; its published figures are 32.5 GB-card figures and
  this card has 22.71 GiB. Install steps and the knobs nobody has measured are in `content/code_generation/INSTALL.md`.

### Removed

- Deleted every coding model that is not served any more: **143.9 GiB** left `/models/gguf`, which keeps only
  Signal Terse Coder i1-Q4_K_M, Qwen4-35B-A3B UD-IQ4_XS (two parts) and the Qwen3-Embedding-0.6B. Presets and their
  sampling entries went from 70 keys to 17 presets on the new 32K/64K/128K/256K ladder, so `bun run switch:list`
  no longer offers models whose files are gone. Measurements of the deleted models stay in `content/results.md`.

- Removed the experimental **arc-llm-lab** engine: the Qwen3.8-27B UD-Q4_K_M weights, the DFlash2 drafter,
  `server/etc/systemd/system/arc-llm-lab.service`, `scripts/arc-llm-lab.Dockerfile`, the helper's `arc-lab` service
  key and the menu entry. `content/code_generation/INSTALL.md` records what a reinstall would take; the unit survives
  on the server as `/root/arc-llm-lab.service.removed-20261214`. The Docker image and `/models/arc-llm-lab-experiment`
  are still there (about 3 GB).

### Fixed

- **The default output cap truncated a task that could otherwise be answered.** `defaultMaxTokens` was 8,192 and
  `complex-ttl-cache` needs 9,714 tokens, so a bare `bun run test:quality` recorded `INCOMPLETE ... finish=length`
  instead of a verdict — on three engines now, not just this one. The default is 16,384, which still fits the smallest
  supported context (30,000 padded input + 16,384 output + 256 template headroom = 46,640) and costs nothing when the
  model stops early, because the recorded figure is the tokens used, not the cap.

- **`repeated-lines` flagged correct answers.** It counted any line repeated eight times, and generated code repeats
  `} else {`, `return this;` and a closing fence often enough to trip it: two answers of the December 15 arcis run were
  flagged for nothing. Only lines of at least 40 characters count now, which is what a stuck generation looks like.

- **An answer that imports a fixture was failed with a message that named nothing.** The sandbox now lists the
  importable specifiers, and every fixture is importable under the name the planted prompt shows
  (`./context/shipping-current.js`) as well as its own path, so an answer that imports the table by the name it was
  given is not failed on a specifier the prompt never listed.

- **The quality sandbox graded answers in the wrong realm.** The answer was evaluated in one `node:vm` context and its
  checks in another, so an answer that asked `Object.getPrototypeOf(value) === Object.prototype` compared against its
  own realm and got `false` for every object the checks built. A correct `deepClone` that returns non-plain objects
  unchanged was therefore recorded as sharing a nested object: the 2026-12-05 Qwen4 UD-IQ4_XS run and the 2026-12-15
  arcis run both logged `Error: shared` for answers that pass the corrected sandbox (re-checked on the server). The
  answer and the checks now share one context; `verifier` is exported and a test runs it locally, so this needs no
  server. Published `deep-clone` verdicts from before this fix are marked unverified in `content/results.md`.

- A switch to **arcis** hung until the 600 s readiness timeout even though the engine was already serving. b70-serve
  names the served model after the Hugging Face repo id it was started with, so the runner's `ARCIS_SERVED_NAME`
  (`qwen4-35b-w4a16`) never appears in `/v1/models` and the helper waited on an id that can never show up. Its
  readiness check now reads the id from `/health` (`{"status":"ok","model":…}`), confirms the listing agrees, and
  prints that id as `MODEL_ID`, so `.env` and the VS Code provider carry the id the engine actually serves.

- `bun run switch:coding` failed with `openvino --model must be an OpenVINO/REPO Hugging Face model` when picking the
  arcis engine. Adding a service means five places, and arcis got four: the allow-list, the presets, the menu and the
  root helper — but not the dispatch chain in `model--switch.ts`, so `--service=arcis` fell into the trailing openvino
  branch. It now has its own branch (runner tag plus optional context, like xe-serve), the trailing branch refuses any
  service that is not openvino instead of absorbing it, and a test asserts every service in the allow-list has a
  `service === "…"` branch in the client.

- `bun run test:quality` failed every run with `Quality sandbox failed: Sandbox failed; install the pinned quality
  image and check Docker on the AI server`, while the pinned image was present and ran fine by hand. The verifier was
  sent to the server as `python3 -c '<script>'` with every single quote escaped as `'\''`, and Bun on Windows collapses
  a backslash level of the ssh argument, so the verifier's `\n` escapes arrived as real newlines and node refused to
  parse it. The script now travels base64-encoded in one short command
  (`python3 -c 'import base64;exec(base64.b64decode("…"))'`); base64 carries no quote and no backslash, so no layer can
  rewrite it, and the answer and its checks still go over stdin, which the shell never sees.

- **The same command then failed for a different reason: it was too long.** A command above roughly 8 KB arrives at the
  server truncated, and the remote zsh reports `unmatched '` rather than running anything — which read as a broken
  sandbox image. The verifier plus its transport sat just over that line once the Bun rewrite landed. The script is now
  gzipped before it is encoded
  (`python3 -c 'import base64,gzip;exec(gzip.decompress(base64.b64decode("…")))'`), which takes the command from about
  9 KB to about 4 KB and leaves room for the verifier to grow. A test pins the size.

- The speed test's RAM column measured the wrong process. The probe ran `pgrep -x llama-server` over SSH, which matched
  the unrelated `llama-embed` container while xe-serve was serving, so the first xe-serve row recorded 1,581 MiB for a
  process that was not running the model. The probe now resolves the engine by systemd unit — one of the seven units in
  the helper's `SERVICES` map — and sums `VmRSS`/`VmHWM` over that unit's processes, reaching Docker-backed engines
  through their container scope. A missing AI_SSH_HOST, two engines active at once, or a Docker unit with no container
  yields no figure instead of a wrong one (`scripts/model--test/model--test.memory.ts`, with a test asserting the unit
  list still matches the helper).

- Switching to xe-serve at a context failed with `ValueError: xe-serve.service has no runner ExecStart`: the helper's
  rewrite matched only a bare `ExecStart=/models/xe-serve/run-*.sh`, while the live unit carries the context argument
  the previous switch wrote (`run-qwen4-35b-exl3-3.65.sh 65536`). The pattern now accepts an optional context, so a
  second switch rewrites the argument instead of aborting; covered by a test that rewrites a unit which already carries
  one. No switch was run against the live unit while fixing this.

- `bun run switch --preset=qwen4-xeserve` failed with the usage line: the service allow-list in
  [model--switch.ts](./scripts/model--switch/model--switch.ts) still named only llama, Strata, Xenithium and OpenVINO, so
  the xe-serve presets and menu entries died before SSH. The list now comes from `services` in
  `model--switch.constants.ts`, and a test checks that every service the client names is in the root helper's `SERVICES`
  map, that every preset names a known service, and that every menu entry's args do too.

### Added

- 39 GiB of swap on the AI server, tuned for inference: a new `ubuntu-vg/swap` logical volume on the NVMe beside the
  existing 8 GiB `/swap.img`, plus `/etc/sysctl.d/99-ai-inference.conf` (`swappiness` 10, `page-cluster` 0,
  `min_free_kbytes` 1 GiB, `watermark_scale_factor` 100, dirty-page caps by bytes). Documented with the reasoning in
  [setup.md](./content/setup.md)'s host checks; zram and `swapoff /swap.img` were considered and declined there. No service
  was restarted and no service changed state.

- **xe-serve**, a fourth language service: `bun run switch --preset=qwen4-xeserve`
  (or `--service=xe-serve --model=qwen4-35b-exl3-3.65`) now offers Qwen4-35B-A3B from EXL3 3.65 bpw on Level Zero
  beside llama.cpp, Strata and Xenithium. The engine is built from source in `/models/xe-serve/source` with 0-spill
  `bmg_g21` kernels, the checkpoint and its n-gram table are downloaded, `xe-serve.service` is installed disabled, and
  the helper, the `switch:coding` menu and the presets know the service. Switching to it takes the GPU away from the
  model an agent session is using, so nothing is started automatically.

- First xe-serve measurement, at 65,536 context (`content/results.md`,
  `test-results/qwen4-35b-exl3-3.65/2026-12-15T12-17-18-087Z.json`): 88.40 tok/s decode, TTFT 57 ms, reasoning left
  on. The row states why it is not comparable with the llama.cpp Qwen4 rows — engine, quant, reasoning setting and rung
  all differ — and its quality and its 131,072 rung were still unmeasured. Engine RAM is left blank for that run because
  the probe of the day measured the wrong process (see Fixed).

- xe-serve measured at **131,072**, the rung its runner allows (`content/results.md`,
  `test-results/qwen4-35b-exl3-3.65/2026-12-15T14-38-19-337Z.json` and the matching version 3 quality run):
  **89.10 tok/s** decode, TTFT 51 ms, reasoning off, and **6/10 basic tasks** against `qwen4-baseline`'s 9/10 on
  different weights. Engine RAM measured for the first time with the fixed probe: 9,316 MiB peak, 9,954 MiB high-water
  mark at that rung, against ~3.0 GiB idle at 65,536. Decode did not fall between the rungs, so the extra context costs
  memory rather than speed on this engine. `qwen4-xeserve` is `tested: true` again.

- Presets now carry a short measured `note` and the menus surface it: `bun run switch:coding` labels every llama.cpp
  entry with what was measured (Qwen4 baseline 63.0 tok/s and 9/10 basic tasks as the default pick, MTP +4%, expert cache
  +2%) and prints the choice it is about to make, warning when that rung has never run on this B60; Strata's Qwen4 row
  says its quant differs from llama.cpp's. `bun run switch:list` and the per-preset line print the same note.

- First measured results for Qwen4-35B-A3B on this B60, from one `bun run suite` run of nine configurations at 131,072
  context (`content/results.md`). Decode: llama.cpp UD-IQ4_XS 63.0 tok/s (9/10 basic tasks), MTP on 65.6 (+4%), expert
  cache 64.1 (+2%), Terse Coder 37.4, Strata UD-Q4_K_XL 54.8. No SYCL switch changed decode beyond the ~2 tok/s repeat
  spread; `GGML_SYCL_ENABLE_XMX_ESIMD=0` cost ~2%, so upstream defaults stay. The prefill column is flagged as not
  comparable across rows. `content/recommendations.md` now names Qwen4 UD-IQ4_XS at 131K as the coding default, and the
  presets measured by that run are marked `tested: true` in `scripts/model--switch/presets.json`. Complex and long
  tasks, Xenithium and every other context remain unmeasured.

- **The whole evaluation in one command**: `bun run suite` (and `bun run suite:dry`) updates Strata, llama.cpp and
  Xenithium, then works through `scripts/benchmark--suite/matrix.json` - clear the SYCL switches, set the ones an entry
  names, switch to its preset, run the speed test and the quality suite, save a row per configuration to
  `test-results/suite/<timestamp>/results.md` and `results.json`. Entries are validated against `presets.json` and the
  helper's knob table before anything on the server is touched, drift in `server/` stops the run, and a non-interactive
  shell has to pass `--yes`. The shipped matrix is Qwen4, Terse Coder and Strata at 131,072 with each SYCL switch on its
  own; **nothing in it has been measured on this B60 yet**, so `content/results.md` still has no Qwen4 row. Only
  `bun run suite:dry` was exercised here.

- **One command per Intel SYCL switch, reversible in one more**: `tune:list`, `tune:sparsefa`, `tune:mmid`,
  `tune:gather`, `tune:esimd`, `tune:graph`, `tune:set`, `tune:unset` and `tune:reset` put `-e NAME=VALUE` on the Docker
  command inside `llama-cpp.service` through `llama-model-switch --sycl`, which owns the names and the values it accepts
  (`scripts/engine--tune/`). A model switch keeps the switches on the unit, nothing is restarted, and every write takes a
  timestamped backup with rollback if the install step fails. Defaults come from llama.cpp v1.1.1
  `docs/backend/SYCL.md`; **no switch has been measured on this B60**, so each stays a hypothesis to test rather than a
  setting to keep. Only `tune:list` was run against the live server, and it changed nothing. `bun run install:server
  --apply` now refuses files with CRLF line endings, which had broken an installed copy's shebang while writing this.

- **One command per engine, with a way back.** `bun run versions` reports installed vs newest upstream for all three
  engines without changing anything; `update:engine:strata` / `rollback:engine:strata`, `update:engine:llama` / `rollback:engine:llama` and
  `update:engine:xenithium` move each engine forward. Strata is a Git clone on the server, so the update checks out the release
  tag the signed feed offers and runs `./setup.sh --update`; before that it copies the current tag, the installed engine
  list and every `strata-*.json` / `run-*.sh` into `/models/Strata/.cookbook-rollback/<timestamp>/`, which the rollback
  restores together with `strata components rollback`. The llama.cpp image is re-tagged as `:previous-server-intel`
  before the pull, so `rollback:engine:llama` puts it back. Neither command restarts a service: Strata refuses to touch an
  engine while a model serves port 8080 unless you pass `-- --stop-model`. Xenithium has no prebuilt binary, so its
  command moves the checkout and prints the throttled image rebuild.

- Qwen4-35B-A3B can now be served by llama.cpp straight from `bun run switch:coding`: three preset groups
  (`qwen4-35b` MTP off, `qwen4-35b-mtp` with the MTP draft head, `qwen4-35b-moe` for the expert cache), each at
  32K/64K/128K/256K, plus an optional `--profile=NAME` flag on `bun run switch` that overrides the preset's own
  profile. A profile is a fixed llama.cpp flag set defined in the root helper — `qwen4` adds
  `--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU`, `qwen4-moe-cache` adds `--moe-cache-mib 4096` on top.
  The helper refuses any name it does not define and re-strips stale profile flags when the unit is rewritten. **Untested
  on this B60**; see `content/setup.md#3-switch-models`.

### Changed

- **Quality runs now know which reasoning levels a model actually has.** The new
  `scripts/model--quality/model--quality.reasoning.ts` records the chat-template levels verified for each served model:
  Signal Terse Coder accepts none/low/medium (from the 2026-11-27 suite), while Qwen4-35B-A3B, the Qwen3.8 builds and
  Inkling have **no verified level**. A level a model does not have is no longer sent as `reasoning_effort`; for an
  unverified model the suite runs once with the parameter omitted and says so on stdout and in `test-results/runs.jsonl`
  (`reasoningEffort: "unspecified"`). `test:quality:*:all-models` skips a model that cannot take the requested level
  instead of switching to it and measuring nothing. Requesting a level nothing accepts fails before any switch, naming
  the accepted list. **The table's unknowns are still unknown** — verifying a template is a manual step.

- **128K is the recommended context everywhere.** Every real task on this server is large, so `bun run switch:coding`
  marks the 131,072 rung as the pick for llama.cpp and Strata (Strata Qwen4 UD-Q4_K_XL and Xenithium joined it), and
  the llama preset family now puts its base name at 128K with `:ctx32k` variants next to `:ctx64k` and `:ctx256k`, the
  same shape the Terse Coder presets already had. Smaller rungs stay selectable but are documented as diagnostics for
  finding where a model stops loading, not as benchmarks; `AGENTS.md` now asks for measurements at 131,072. Xenithium's
  ladder stops at 131,072 too, which is what its installed runner serves (`XEN_MAX_CONTEXT`) — offering 262,144 could
  only ever be refused. **The 128K Qwen4 presets are untested**; nothing here was measured on the B60.

- The Strata menu now offers only contexts that have both a config and a runner on the server (checked read-only):
  Coder IQ1_M 32K/64K/128K, Qwen IQ2_XS 64K/128K, Inkling SQ-20 65K only, Qwen4 UD-Q4_K_XL 64K/128K. The dead
  `qwen4-strata:ctx32k` and `qwen4-strata:ctx256k` presets are gone, so no menu choice fails with a missing file.
  `content/setup.md` also warns that Xenithium needs an explicit `--context`, since its only installed runner still
  defaults to the 49,152 size the ladder no longer has.

- `test:quality:ctx49k` and `ctx57k` were removed with the old ladder; `test:quality:ctx262k:complex:all-models` is new
  (262,144 allocation, 245,760 prompt tokens). Quality comparisons against 49,152 or 57,344 allocations fail early now
  instead of after switching models.

- Renamed the generated-output folder `data/` to `dist/` and gitignored the whole directory: switches write `dist/vscode.json` and `dist/pi.json`, and the image-style selection lives in `dist/image-style.json`.

- The switch context ladder is now only 32,768, 65,536, 131,072 and 262,144 tokens. Every llama preset offers all four sizes (`:ctx256k` variants are new and untested), the former 49,152/57,344 presets and menu entries are gone, and their defaults moved to 65,536. Inkling stops at an untested 65,536 (131K+ still cannot fit), Xenithium gets an explicit `--context` since the runner default left the ladder, and the TTS preset keeps its fixed 4,096-token context. Docs and the AGENTS evaluation rule follow (at least 65,536 allocated).

- The server helper `llama-model-switch` now refuses any context outside the ladder for llama.cpp,
  Strata ctx tags and Xenithium (including its runner default), with an error naming the allowed
  sizes; the re-copied unit matches the repo file.

- New `server/` folder mirrors every server-side file at its real absolute path (the root helper as
  `server/usr/local/sbin/llama-model-switch` — no `.py` suffix, it moved out of `scripts/model--switch/`,
  four systemd unit baselines, the sudoers fragment) with `server/README.md` explaining what is
  deliberately absent. `bun run install:server` reports drift for the files that must stay in sync
  (helper, sudoers); `-- --apply` installs changes without restarting anything. Unit baselines are
  listed but never compared or applied because switches rewrite them.


- Every preset GGUF now has a sampling entry in `scripts/model--switch/sampling.json` with the model card's thinking-mode recommendation (Qwen3.8 family and derivatives 1.0/0.95/20, Qwen3.6 the same, Signal Terse Coder 0.6/0.95/20/repeat 1.05 per its author's card), so `bun run switch` starts llama.cpp with each model's own settings instead of bare defaults; `content/models.md#recommended-sampling-per-model` lists the values and sources.

- Removed Tiel-Coder 35B-A3B MTP as a deprecated model: its presets and sampling entry are gone from the switch scripts and it no longer appears in the model shortlists. The recorded speed-test numbers stay in the results log marked historical.


### Fixed

- **Fixed after the first real suite run (2026-12-14)**, both found by running `bun run suite` on the server:
  - the runner passed every element of a command through `path.join(root, "scripts", …)`, so `tune:reset` reached
    `engine--tune.ts` as an absolute path and the suite stopped at the first entry. Only the script name is resolved now
    (`commandLine`, with a test that arguments survive untouched).
- Fixed: a llama.cpp switch now always drops the previous profile's flags (`--load-mode`, `--lazy-mode`, `-ot`,
  `--moe-cache-mib`). After measuring `qwen4-35b-moe-cache` the 4096 MiB expert cache stayed in `llama-cpp.service`, so
  the next preset (`terse`) crash-looped with *"MoE cache requires a MoE model"* until the readiness wait ran out. The
  root helper also stops waiting when the unit has already failed: it reports the journal's last error lines at once and
  rolls back instead of timing out after 360 seconds. Untested against a real switch until the next `bun run suite`.
- Added `bun run suite -- --resume[=<folder>]`, which continues an interrupted run: finished rows are copied into a new
  report (`resumedFrom` names the source folder) and only the configurations still missing are measured. A row is reused
  only when its preset, context and SYCL switches match the matrix entry exactly and its status is `done`, so failed or
  half-measured entries always run again; the engine update phase is skipped so the copied numbers stay meaningful.
  Unmeasured: the resume path itself has not been exercised against a real server yet.
- Fixed: picking the recommended **128K** rung in `bun run switch:coding` served Strata at its base config's context
    (Qwen4 UD-Q4_K_XL came up at 65,536). The shortcut "the recommended size needs no argument" is only true for llama.cpp
    presets, whose base name *is* the 128K rung; Strata picks a config file from `--context`, so it now always gets an
    explicit `--context=<size>`. The switch also prints which installed variant it used (`... as qwen4-ud-q4_k_xl-ctx131072`)
    so a silent fallback to the base config is visible. A test asserts every Strata model passes its context at every rung.
  - `tune:set` only accepted its token as a separate argument, so the runner's `set=sparsefa=1` was read as a knob name
    and every tuned entry failed. Argument parsing moved to `engine--tune.args.ts`, which accepts `knob=value`,
    `set knob=value` and `set=knob=value` alike, with tests for all three.
  - `update:engine:strata` checked out a **tag**, and Strata's own `setup.sh --update` refuses a detached HEAD ("This folder is
    on a fixed release, not a branch"), leaving the source at v0.2.31 with the venv, installed configs and engines still
    on 0.2.28. It now fast-forwards `main` to origin (`checkoutBranch`) and reports the tag it lands on; a checkout left
    half-updated is finished with `bun run update:engine:strata` again or undone with `bun run rollback:engine:strata`.


- `bun run switch:coding` now asks in three steps: first the engine (llama.cpp, Strata, arc-lab), then the model for that engine, then the context size. The context menu marks the recommended size and the maximum size, and the hardware line is detected on the server over SSH (GPU model and VRAM from `lspci`, system RAM from `/proc/meminfo`) instead of hardcoding the B60, so the menu also works on machines with more RAM or several Intel GPUs. The reported GPU memory is the BAR size from `lspci` (32 GB on the B60, whose VRAM is 24 GB).

### Fixed

- Strata switching no longer offers 131,072 context for Inkling-2-Mini SQ-20: its 14.62 GiB of experts leave no room for the 131K KV cache on the 24 GB B60, so the engine exited before it was ready and the switch left the server without a model. The menu now caps Inkling at 57,344, a direct `--context` above the cap is refused before anything is touched, and the broken 131K variant files were removed from the server.

- The Strata context-variant generator now writes `--max-context` as a number and compares it as a number, matching configs generated by `strata launch` (which use numbers) instead of the string the old code wrote and could not compare.

- Linked the installed Strata Qwen4-35B-A3B config and runner under the tag the switch helper accepts (`qwen4-ud-q4_k_xl`) instead of the generated `qwen4-35b-a3b-ud-q4_k_xl`, and documented the names in `content/setup.md`; the generated names made `bun run switch --service=strata --model=qwen4:UD-Q4_K_XL` report the model as not installed.

- Gave the Strata Qwen4-35B-A3B run config the `"host": "0.0.0.0"` binding that `setup.sh` writes for every other model. Its config came from `strata launch`, which keeps the `127.0.0.1` default, so the engine loaded and reported ready on the server while `bun run switch` failed with `ECONNREFUSED` from the client; `content/setup.md` now says to pass `--access lan`.

- Pi setup now caps model output at 32768 tokens instead of 8192 and sends llama.cpp's per-request `thinking_budget_tokens` (16384 at high by default), so Qwen4 replies with high thinking enabled are no longer truncated mid-answer when reasoning tokens share the output budget.

- The helper reads a Xenithium runner's settings as literal assignments, so its error now says that a
  `$VARIABLE` default cannot be read; the runner keeps a literal `XEN_CONTEXT` default and applies an argument.
- `switch --service=xenithium` takes a context again: the menu offers the usual ladder and passes it to the runner as an argument, which serves up to its `XEN_MAX_CONTEXT` (131,072 here) and refuses more.
- `switch:coding` now offers 128k context where the model has a `:ctx128k` preset, and only offers context sizes that actually exist for the chosen model (Qwen4-35B has 32k/64k/128k but no 49k/57k, which previously produced an unknown-preset error); `--context=131072` is now accepted for direct Strata and arc-lab switches as well; every service shares one context ladder in `scripts/model--switch/model--switch.constants.ts`.

- Restore root config and runner links when a new Strata model is installed with the updated terminal layout; new installs are untested on the server.

- Corrected and strengthened local-model quality tasks, isolated generated code on the AI server, supplied long-context fixtures, and distinguished truncated responses and server errors from failed answers.

- Stop remote memory-monitor loops after a speed test disconnects.

### Added

- Added Xenithium (Apache-2.0 native SYCL engine, v0.1.0) as a fourth experimental language service:
  `bun run switch --service=xenithium --model=RUNNER_TAG`, a `Xenithium` group in `bun run switch:coding`,
  `scripts/xenithium.service`, and a `xenithium` branch in the switch helper that reads the model ID and context
  from the installed runner script. The menu asks it no context size (the runner carries one), and the helper
  refuses a context that runner does not serve. On the server: engine source at tag v0.1.0, the `xenithium:beta`
  image (4.13 GB, built with `--build-arg XEN_BUILD_JOBS=6` from `scripts/xenithium.build-jobs.patch`), the
  Qwen3.8-27B W4A16 checkpoint (18.14 GiB), a runner and a disabled unit. It loads on this B60 in 44.5 s and serves,
  and its memory plan fits at 49,152, 65,536 and 131,072 tokens; throughput is still unmeasured. See
  `content/setup.md`, section 8.

- Xenithium now works with the rest of the tooling: `bun run pi` reads its context from `max_model_len`
  (as do the quality runs and their comparison check), and the post-switch verification accepts its
  body-less `/health`. Its padded long-context quality tasks still need a token-counting endpoint, which
  the engine does not expose; the error says so.

- Added `bun run test:quality:ctx128k:complex:all-models`, the 114,688-token input target for the 131,072 allocation, to the all-model complex-quality comparisons. Untested on the B60 until recorded in `content/results.md`.

- Strata Qwen4-35B-A3B: updated the server's Strata checkout to 0.2.28 and installed Qwen4-35B-A3B (Unsloth UD-Q4_K_XL, 36.2 GB) through the prebuilt `strata-q4-lite` 0.1.74 SYCL engine; `bun run switch --service=strata --model=qwen4:UD-Q4_K_XL` and the `qwen4-strata` presets select it. First start is untested on the B60 until recorded in `content/results.md`.

- Pulled the 2026-12-05 `ghcr.io/ggml-org/llama.cpp:server-intel` image, which recognizes the Qwen4 `qwen4` pre-tokenizer (the 2026-10-06 image failed to load Qwen4-35B-A3B). Verified in a one-off container; the full model load on the B60 is untested until the GPU is free of the active model.

- Added per-model llama.cpp sampling defaults in `scripts/model--switch/sampling.json` (keyed by GGUF basename, e.g. `temperature`, `top_p`, `top_k`, `min_p`, `presence_penalty`, `repeat_penalty`). The switch now passes them to the helper, which rewrites the `--temp`/`--top-p`/`--top-k`/`--min-p`/`--presence-penalty`/`--repeat-penalty` flags in `llama-cpp.service`; clients can still override per request. Seeded with the Qwen4-35B-A3B manual values; the helper was reinstalled on the server.

- Added `:ctx128k` (131072) presets for every llama model, so all language models now have 32k, 64k and 128k context variants; the Qwen4-35B-A3B preset gained `:ctx32k`/`:ctx64k`/`:ctx128k` as well. All new presets are untested; 128k contexts on 27B/35B models are memory-tight on the 24 GB B60 and may not load.

- Added `bun run switch:image` to select Qwen, FLUX or SDXL checkpoints, or any installed fantasy LoRA for the command-line image and image-test workflows.

- Added six recent fantasy and D&D LoRAs compatible with the installed FLUX.1-dev and SDXL checkpoints, and tested generation on the B60.

- Installed fantasy style LoRAs and SDXL alongside FLUX, with ComfyUI switching instructions and base-model compatibility notes.

- Installed Vintage Fantasy Illustration FLUX LoRA and its FLUX.1-dev FP8 base checkpoint.

- Inkling-2-Mini SQ-20 in the coding model selector, with a 57,344-token default for the 24 GB B60 and an installation prerequisite check.

- Added repeatable 49K, 57K, and 64K all-model complex-quality comparisons with recorded sampling settings and long-input targets.

- Added selectable 32K, 49K, 57K, and 64K contexts for coding models, including Strata, arc-lab, and no-MTP variants; new combinations are untested unless otherwise recorded.
- Experimental arc-lab service for Qwen3.8-27B with a patched Vulkan engine and DFlash2.
- llama preset `qwen38-pi-arc-tuned` (plus `:ctx49k` and `:no-mtp`) for the Greatjedi Qwen3.8-27B-pi Intel Arc tuned MTP Q4_K GGUF.
- Added a TRELLIS.2 model download command; its 3D workflow is not yet integrated or tested on the B60.
- Configured Pi on the AI server for the current local Strata Coder model.
- Image generation with ComfyUI on Intel XPU: `update:model:*`, `image:start`, `image`, plus `image:test` for timed fantasy prompts (one image tested on the server).
- `AGENTS.md` describing the project for agents.
- Manuals per task in `content/{text,code,image,3d}_generation` and `content/text_to_speech` (INSTALL, TEST, USAGE).
- Hunyuan3D 2.1 image-to-3D service (`update:model:hunyuan3d`, `3d:start`), tested for shape generation, and Qwen3-TTS speech through llama.cpp (`switch:tts`, `tts`), untested on the server.
- `bun run pi` writes the Pi coding agent provider for the served model.

### Changed

- Renamed npm scripts: `quality` is now `test:quality` and `test` is now `test:speed`; docs and script usage notes updated to match.

- Tested all six fantasy style LoRAs on the B60 using the ComfyUI style workflows and recorded timings and visual observations.

- Updated the B60 server's Strata checkout to 0.2.23 and built SYCL engine 0.1.70 for `bmg-g21`; documented the runtime path migration and distinguished the old Coder shard's baseline results.
- Installed Inkling SQ-20 and verified a short coding response at 57K context; downloaded and prepared the updated Coder shard.

- Recorded the partial November 27–28 version 3 quality sweep across 12 configurations and revised coding recommendations with failures, truncations, and latency tradeoffs.

- Publish the latest completed complex-model comparison and its best completed result in `content/results.md`.

- Recorded the partial Dirk 57K quality run and consolidated recommendations across local tests.
- Recorded the latest Signal Terse Coder 57K quality run and its unsupported `high` reasoning requests.
- Replaced the coding command list with `bun run switch:coding`, which selects the model, approach, and context interactively.
- Recorded arc-llm-lab speed and manual coding-quality observations, including 54.5K-input tasks, and updated the coding recommendation.
- The smallest coding-model context is now 49,152 tokens: `:ctx32k` presets became `:ctx49k` (duplicates of existing `:ctx49k` presets were removed).
- Tested the Greatjedi Qwen3.8-27B-pi Arc-tuned Q4_K quality tasks on the B60 (basic and complex at low and medium; the high pass and long tasks returned empty server responses and need a rerun) and recorded the results.
- `content/results.md` now opens with cross-model comparison tables (basic 10, complex 5, long context) and the Qwen3.8-27B retest and Strata IQ2_XS sections use tables instead of prose.
- Compared four models on two project tasks and a 45K-input check; selected Strata Flash-Next Coder as the Pi default at the user's request.
- `bun run pi` now updates Pi's default model as well as its provider configuration.
- Download the Hunyuan3D paint configuration files alongside its weights, and record the current Intel paint-loader failures.
- Tested Qwen3.8-27B-pi on the B60, renamed its coding command to include `27b`, and recorded its JavaScript and context results.
- Compared three installed coding models on complex JavaScript and repository-context tasks, and recorded the results and limitations.
- Added both installed Strata models and the downloaded Qwen Q4_K_XL and Tiel-Coder models to coding switches, with larger context defaults based on B60 results where available.
- Tested Strata's Qwen3.8-Flash-Next IQ2_XS on the B60 and recorded the first speed and basic quality results.
- Documentation moved from `pages/` to `content/`; generated config files are written to `data/`.

## 1.0.0 - 2026-10-18

- chore(release): add changelog and release scripts
- feat(quality): add long-context and hard tasks, 131K presets, and recommendations
- docs: merge setup and model guides, drop archive and per-script READMEs
- feat(scripts): add switch presets, quality harness, and run log
- feat(scripts): add model delete, per-service VS Code providers, and new model results
- docs: add Tiel-Coder 35B-A3B UD-Q4_K_XL MTP speed test entry
- feat(scripts): add switch:qwen38-27b-intel-tuned script for Intel Arc tuned Qwen3.8-27B model
- Fix link to private model log
- Restructure docs into pages/ and replace model/bench scripts with switch/test
- docs: fix stale speed-test result link anchors
- docs: restructure speed test results and add Strata benchmark data
- docs: link the experimental Strata service from the main server guides
- docs: add Strata server setup and VS Code IDE config guides
- Add RAM sampling to model speed tests
- Add B60 model workflow and update guides
- Update cookbook documentation across all guides and speed test results
- docs: update
- docs: update
- Configure Qwen3.8 IQ3_M as active B60 model
- Document Unsloth Qwen3.8 B60 setup
- Organize Intel Arc B60 setup and model guides
- Add Intel Arc B60 local LLM cookbook
              
