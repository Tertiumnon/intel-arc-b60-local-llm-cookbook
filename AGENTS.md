# AGENTS.md

Cookbook and tooling for running local AI models on one 24 GB Intel Arc Pro B60
server (Ubuntu 26.04, Docker, systemd). Nothing here runs on the dev machine: scripts
drive the server over SSH and call its API on port `8080`.

## Layout

- `content/` — the published docs. `setup.md` is the entry point, then `models`, `clients`,
  `recommendations`, `results`. Per task: `text_generation/`, `code_generation/`, `image_generation/`,
  `3d_generation/`, `text_to_speech/`, each with `INSTALL.md`, `TEST.md`, `USAGE.md`. Change docs together with the code they describe.
- `profiles/` — one directory per engine, holding one pair per engine--model--quant: a `.md` narrative
  (recommended params, what is used here, B60 measurements) and a `.yml` with the serving/sampling config;
  the switch's own configs (`model--switch.preset.yml`, `model--switch.strata.yml`, `model--switch.params.yml`,
  `model--switch.constants.yml`) sit at the `profiles/` root and llama sampling lives in the llama profile ymls.
  Switching never writes to these files: they are static, git-tracked config, and what is live belongs to the
  server (see `bun run list`) and the local `.env`/client config a switch updates.
- `scripts/` — Bun + TypeScript commands, one directory each, named `area--action/area--action.ts`
  (`model--switch`, `model--test`, `image--start`, ...). Run them through `package.json` scripts. Two of them are shared
  rather than commands: `ssh--run/` is the only way a script reaches the server (alias validation, one runner,
  `requireSuccess`) and `cli--run/` is the only way a command ends (one message on stderr, exit 1).
- `.agents/skills/adding-new-engines-or-models/SKILL.md` — the project skill (runbook) for adding a model or an
  engine: the three layers that must agree
  (client, helper, server files), the engine capability gate, a wiring checklist and a failure-mode catalogue. Read it
  before touching `scripts/model--switch/` or the root helper.
- `server/` — server-side files mirrored at their real absolute paths: `server/usr/local/sbin/llama-model-switch`
  installs to `/usr/local/sbin/llama-model-switch`, and so on. It holds the only root helper (allowed
  through sudoers), the hand-installed systemd units under `etc/systemd/system/` (`strata`, `xenithium`,
  `comfyui`, `comfyui-3d`; the helper rewrites their `ExecStart` on every switch), and the
  sudoers fragments under `etc/sudoers.d/`. Any new service must be added to the helper's `SERVICES` map,
  with its unit and sudo rule mirrored here too. Sync the host with `bun run install:server` (drift report;
  add `-- --apply` to install; nothing is restarted). See `server/README.md` for what is deliberately absent.
- `dist/`, `images/`, `test-results/`, `.env` — generated or private, git-ignored. Never commit them.

## Related host

The same operator runs a second local LLM box - an NVIDIA RTX 4060 Ti 8 GB on CachyOS - with its own cookbook at
`/home/vb/Repos/ai/nvidia-rtx-4060-8gb-local-llm-cookbook` (same Bun + TypeScript conventions; its AGENTS.md is the
authority there). Measurements, VRAM fits and engine versions do not carry across the two hosts: every figure in this
repo is measured on the B60 server, and the 4060 repo's are measured on that card.

## Server model

One service owns port `8080` at a time: `llama-cpp` (`/v1`), `strata` (`/v1`), `xenithium` (`/v1`, experimental,
not measured here), `xe-serve` (Level Zero, installed 2026-12-14, measured 2026-12-15 at 65,536 and 131,072), `arcis`
(Level Zero, Docker; image `1.14.0-bmg-g21` since 2026-12-25, where the B60 is `CardSupport::Full` and the old
`ALLOW_B60_EXPERIMENT=1` gate is gone; Qwen4 measured 2026-12-15 at 131,072 only on 1.9.1; Muse Glimmer installed
2026-12-25, unmeasured), `inferzero` (Level Zero, GGUF checkpoints, built-in MTP, installed 2026-12-25,
unmeasured, runner caps 131,072), `b-line` (Xenithium fork, native build at `v1.4.0-rc1`, Muse-Glimmer
W4-g32 + QAT-g256 + DBlaze-P8, runner caps 131,072, unmeasured), `openvino-model-server` (`/v3`, archived),
`comfyui` (images), `comfyui3d` (Hunyuan3D).
Speech (Qwen3-TTS) is a llama preset. Starting one
disables the others, so image generation and the language models are mutually exclusive.
Never run a switch while another agent session is using the GPU; the user switches by hand.
Run a `switch:*` command to get a language model back after `image:start`.
Models live in `/models` on the server (`/models/gguf`, `/models/comfyui/models`).

## Commands

Copy `.env.example` to `.env` first (`AI_SSH_HOST`, `AI_SERVER_HOST`, `AI_API_KEY`, ...).

| Command | What it does |
|---|---|
| `bun run switch:coding` / `switch:list` | Choose a coding model and context, or list llama presets |
| `bun run test:speed`, `list`, `test:quality` | Speed test, list served model, quality tasks |
| `bun run test:quality:ctx64k:complex:all-models` (also `ctx128k`, `ctx262k`) | Compare coding models inside one context allocation: prompt target 49,152 / 114,688 / 245,760 tokens |
| `bun run delete` | List or remove model files on the server (dry run by default) |
| `bun run pi` | Point the Pi coding agent at the served model |
| `bun run opencode` | Point opencode at the served model (`~/.config/opencode/opencode.json`) |
| `bun run playwright` | Give Pi a Playwright MCP browser (headed Chromium, persistent profile in `~/.cache/playwright-mcp/profile`); `-- --headless` for no display |
| (client naming) | Pi, opencode and VS Code all use `{server}--{engine}--{author}--{model}--{quantization}` display names (author dropped when the engine reports none); the `id` stays the server's `/models` id |
| `bun run update:model:qwen-image` / `update:model:z-image` | Download image models to the server |
| `bun run image:start` / `3d:start` | Start ComfyUI for images (`0.2.0-b2`) or Hunyuan3D (`0.1.0-b8`) on port 8080 |
| `bun run update:model:hunyuan3d` | Download Hunyuan3D 2.1 files to the server |
| `bun run switch:tts` / `tts "text"` | Serve Qwen3-TTS via llama.cpp, speak text into `audio/` |
| `bun run image "prompt" [--size=WxH]` | Generate a fantasy image into `images/` |
| `bun run image:test [--only=a,b] [--size=WxH]` | One timed image per fantasy prompt (`scripts/image--test/image--test.prompt.yml`) into `test-results/` |
| `bun run versions` | Read-only: installed vs newest upstream for Strata, llama.cpp and Xenithium |
| `bun run update:engine:strata` / `rollback:engine:strata` | Move Strata to the newest release (or back), swapping stale engine components; stops the serving services first and starts them again after |
| `bun run update:engine:llama` / `rollback:engine:llama` | Pull the newest llama.cpp SYCL image, or restore the previous one by tag |
| `bun run update:engine:xenithium [-- --tag=vX.Y.Z] [-- --ref=N]` | Move the Xenithium checkout to a newer release, tag, or a pull request head / any resolvable ref; image rebuild stays manual |
| `bun run suite` / `suite:dry` | Update engines, then switch/tune/measure every entry of `profiles/benchmark--suite.matrix.yml` into `test-results/suite/`; `-- --resume` continues the newest run instead of re-measuring it |
| `bun run tune:list` | Read-only: Intel SYCL switches, what the unit passes now and their upstream defaults |
| `bun run tune:sparsefa` / `tune:mmid` / `tune:gather` / `tune:esimd` / `tune:graph` | Turn one SYCL switch on in `llama-cpp.service` |
| `bun run tune:set` / `tune:unset` / `tune:reset` | Set a value the helper allows, drop one switch, or clear all of them |
| `bun run update:engine:xe-serve` / `rollback:engine:xe-serve` | Move xe-serve to a release tag (or back): stops the serving services, saves the live binary **and kernel pack**, checks the tag out, rebuilds, verifies `--version`, restarts. `-- --check` is read-only; `-- --tag=vX.Y.Z` pins a release |
| `bun run update:engine:inferzero` / `rollback:engine:inferzero` | Move inferzero to a release tarball (or back): stops the serving services, records the live `current` target, downloads and extracts the release, swaps the `current` symlink atomically, restarts. `-- --check` is read-only; `-- --tag=X` pins a release |
| `bun run update:engine:arcis` / `rollback:engine:arcis` | Move arcis to a newer Docker image (or back): pulls the tag, checks the image's version label, saves the live tag under `/models/arcis/.cookbook-rollback/`, rewrites the runners' image references. Never stops a unit - a pull does not touch a running container. `-- --check` is read-only; `-- --tag=X` pins a release (a bare version takes the `-bmg-g21` suffix) |
| `bun run update:engine:b-line` / `rollback:engine:b-line` | Move b-line to a newer release tag (or back): stops the serving services, saves the live commit and build directory under `/models/b-line/.cookbook-rollback/`, checks the tag out, rebuilds `xenithium-server` with `scripts/build-host.sh`, restarts. `-- --check` is read-only; `-- --tag=X` pins a release |
| `bun run install:server` / `-- --apply` | Drift-check or install the `server/` mirror on the host |
| `bun run install:check` | Read-only survey of the server for this cookbook: hardware, prerequisites, installed components, and fit notes for hardware that differs from the reference host |
| `bun run install:units` / `-- --apply` | Install the mirrored systemd unit baselines that are missing, adapted to this host's user and render GID; never overwrites a live unit |
| `bun run typecheck` | `tsc --noEmit` (run `bun install` first) |
| `bun run typecheck:python` | `mypy --strict` over the two Python files — the root helper and its test harness (`pyproject.toml` lists them; needs `python -m pip install mypy`) |

## Rules for changes

- Follow the global coding rules (strict TypeScript, const arrow functions with return types, no
  `any`, fail fast with an error that says how to fix it, no fallbacks for missing env, no debug logs).
  The Python files are held to the same rule: `server/usr/local/sbin/llama-model-switch` and
  `scripts/helper/helper.executor.py` pass `mypy --strict` (`bun run typecheck:python`). The helper's `SERVICES` and
  `SAMPLING` tables are read out of its source by regex from the TypeScript suites, so they stay flat literals.
- Prefer the newest projects built for Intel Arc (Strata, Intel `llm-scaler`, current models) over
  older generic stacks. Check a model's Hugging Face repo and license before adding it; do not
  invent file names — list the repo tree first.
- **Every engine move goes through an `update:engine:*` / `rollback:engine:*` command.** No engine update is a
  hand-typed SSH sequence: 2026-12-21, a hand-run xe-serve update left `$HOME/.local/bin/xe-serve` pointing at a binary
  that did not exist yet for six minutes, and a switch inside that window died with exit 127. A new engine gets the
  same treatment as `strata--update`: stop the serving units, copy rollback state first, `finally` restart.
- Adding a model or engine follows the `adding-new-engines-or-models` skill: a Strata model is one entry in
  `scripts/model--switch/model--switch.registry.ts` (the single source of truth the switch and the menu derive from),
  the helper's `SERVICES`/`TAG` are the authority, and a Strata pack needs an engine new enough for its expert codecs —
  check `strata.py update --check` before switching, and never update an engine while a model may be loaded.
- Servers are reached only through the SSH alias in `AI_SSH_HOST`. Do not hardcode hosts, keys or
  tokens; the API key in `dist/*.json` is a placeholder.
- Mark anything not run on the real server as untested in the docs.
- For coding-model evaluations, use the existing `bun run test:speed` and `bun run test:quality` scripts. Measure at the **131,072** allocation: real tasks here are large, so 32,768 and 65,536 runs are diagnostics for finding where a model stops loading, never benchmarks. The ladder is 32,768, 65,536, 131,072 or 262,144. Record the actual input length.
- Use Conventional Commits. Stay on the checked-out branch; do not push unless asked.
- SYCL tuning goes through `bun run tune:*` only. The names and accepted values live in the root helper's table;
  never hand-edit `-e GGML_SYCL_*` into the unit and never add a knob to the client without adding it there.
- Benchmarks come from `bun run suite` with a matrix file, not from hand-typed sequences; add a configuration to
  `profiles/benchmark--suite.matrix.yml` rather than re-running commands by hand.
- Prefer llama.cpp for every model type it supports (text, code, vision, speech); use ComfyUI only where it does not (images, 3D).
- Update `CHANGELOG.md` (`[Unreleased]`) for user-visible changes.
