---
name: adding-new-engines-or-models
description: Runbook for adding a model or an engine to this repo's local-LLM model switcher (Strata, xenithium, xe-serve, arcis, llama.cpp). Use when wiring a new quant/preset/runner, adding a systemd service, or when a switch fails with a tag, config, context or engine-version error. Covers the three layers that must agree (client registry, root helper, server files), the engine capability gate, and the wiring checklist.
---

# Adding new engines or models

The runbook for the two changes that keep breaking the model switcher: putting a new model on an
existing engine, and putting a whole new engine on the server. Every time, the same class of error
comes back — a wiring point missed in one of the places that must agree, or a pack the installed
engine cannot actually load. This skill is the checklist that replaces re-deriving all of that by
hand. It was written after the 2026-12-17 GSQ-RCO pack: correctly installed, correctly wired, and
still refused, because the engine on the card was two releases too old for its expert codecs.

**Read this before touching `scripts/model--switch/`, `server/usr/local/sbin/llama-model-switch`, or
`/models` on the server.** Then run `bun test scripts/model--switch/` and `bun run typecheck`; both
must be green before you switch anything.

## The mental model: three layers that must agree

A switch is `bun run switch ...` (client, TypeScript, dev machine) → SSH →
`/usr/local/sbin/llama-model-switch` (root helper, Python, server) → rewrite a systemd unit's
`ExecStart` → `systemctl` starts the engine on port `8080`. One service owns port `8080` at a time,
so a switch stops whatever is running.

What "can be served" is decided in three layers, and a new model or engine must be wired into
**every layer that applies**:

| Layer | Where | Decides |
|---|---|---|
| **Client** | `scripts/model--switch/*.ts`, `model--switch.preset.yml`, per-profile yml sampling | Which specs/presets the menu and `--model=`/`--preset=` accept, which contexts are offered, and which tag/config a Strata spec maps to. |
| **Helper** | `server/usr/local/sbin/llama-model-switch` | Which services exist (`SERVICES`), which tag shapes are legal (`TAG`, `RUNNER_TAG`), which contexts are legal (`CONTEXTS`), which flags may be injected (`PROFILES`, `SAMPLING`, `SYCL_KNOBS`). **The authority** — the client only fails early. |
| **Server files** | `/models/<engine>/...` on `ai-b60` | What is actually installed: weights, `run-<tag>.sh`, `strata-<tag>.json`. The helper refuses a tag whose files are absent. |

The helper is the authority. The client lists (`services`, the registry, the presets) exist so a
mistake fails **before** SSH with a clear message instead of inside the helper. When the two drift,
the test `every service the client names exists in the root helper` catches it.

After any helper change, mirror it to the host with `bun run install:server` (drift report) and
`bun run install:server -- --apply` (copy into place; nothing is restarted).

## The quick path: a new Strata model

Strata is the only engine that maps a `family:quant` spec (`qwen4:UD-Q4_K_XL`) to a server tag, and it is
table-driven — one registry entry is the single source of truth. The shortest correct sequence:

1. **Install on the server first.** The helper refuses a tag whose files are absent, so the files
   come before the wiring: weights under `/models/Strata-data/...`, the packed expert arena, then
   `/models/Strata/run-<tag>.sh` (executable) and `/models/Strata/strata-<tag>.json`. The config
   needs `model_name`, `exe: component:strata-q4-lite`, `cwd: /models/Strata/terminal`, and an
   `args` list containing `--max-context <size>`. `content/setup.md`'s December 2026 GSQ-RCO section
   is the worked example.
2. **Check the engine can load it** (the capability gate below) and update first if not.
3. **Add the registry entry** in `scripts/model--switch/model--switch.registry.ts`.
4. **Widen the helper's `TAG`** only if the new tag does not already match it.
5. **Document** in `content/setup.md` and `CHANGELOG.md`, then run the tests.

The menu, the `--model=` dispatch, and the tag test pick the entry up from there. Details and the
other engines follow.

## Path A — a new model on an existing engine

Pick the sub-path that matches the engine.

### A1. Strata model (a `family:quant` spec)

1. **Install on the server** as in the quick path. A ladder size with only one of the two files
   (`run-<tag>.sh` / `strata-<tag>.json`) makes the helper fail, so install both, or install neither
   and let the switch's `-ctxNNN` variant step create them.
2. **Add a registry entry** to `strataModels`: `spec`, `tag`, `label`, `contexts` (only rungs whose
   files exist), `maxContext` when a bigger KV cache crashes the engine rather than missing a file,
   `note` (the measured remark, or that nothing is measured), and `requires` when the pack needs a
   newer engine (gate below). The fit/measured history belongs in this entry's comment — the menu
   derives its rows from here and carries no knowledge of its own.
3. **Widen the helper's `TAG`** only if needed. A new quant of an existing family usually already
   matches (the `qwen4-gsq:IQ3_XXS` entry's tag does); a new family needs a new alternative in the regex. The helper is
   the authority: a tag it does not accept is refused even when the client builds it.
4. **Add a preset** to `model--switch.preset.yml` only if you want `bun run switch --preset=<name>`; the
   `switch:coding` Strata rows come from the registry automatically.
5. **Docs + CHANGELOG.**

### A2. Xenithium / xe-serve / arcis model (a `RUNNER_TAG`)

These engines serve a free-form runner tag; there is no table. The helper checks the tag against
`RUNNER_TAG` and refuses it unless `/models/<Engine>/run-<tag>.sh` exists and is executable.

1. **Install the runner** on the server. It must export the engine's env conventions
   (`XEN_MODEL`/`XEN_CONTEXT`/`XEN_MAX_CONTEXT`, `XES_*`, `ARCIS_*`); the helper reads the model id
   and context from those.
2. **Add a menu row** in the hand-written `xenithium`/`xeServe`/`arcis` arrays in
   `model--switch.coding.ts` so `switch:coding` offers it. `--model=<tag>` works without this step.
3. **Note any context ceiling** the runner declares below the ladder; the helper enforces it.
4. **Docs + CHANGELOG.**

### A3. llama.cpp model (a preset)

llama.cpp is preset-driven: `model--switch.preset.yml` is the source of truth and the menu derives its rows.

1. **Download the GGUF** to `/models` on the server; the helper checks the file exists.
2. **Add the preset** (and `:ctxNNN` variants) to `model--switch.preset.yml`: `service: llama`, `model`,
   `context`, `mtp`, optional `profile` (a key of the helper's `PROFILES` — the only allowed extra
   flags), `note`, `tested`.
3. **Add per-model sampling** to the profile yml beside the .md (`gguf` + `sampling`) if it needs flags (llama.cpp only).
4. **Docs + CHANGELOG.**

## Path B — a whole new engine

1. **Unit + sudoers on the server.** Create `/etc/systemd/system/<engine>.service` and mirror it to
   `server/etc/systemd/system/<engine>.service`; add a sudoers fragment under
   `server/etc/sudoers.d/` if the helper needs new root privilege. `server/README.md` lists what is
   and is not mirrored, and why.
2. **Helper.** Add the service to `SERVICES` (the authority) and a branch to `select()` that
   validates the tag, locates the installed files, reads the model id and context, and rewrites the
   unit's `ExecStart`. Mirror with `bun run install:server -- --apply`.
   An engine whose unit points at an installed `run-<tag>.sh` that declares its own settings does **not** need a new
   branch: add one row to `RUNNER_ENGINES` in the helper (root path, setting prefix, checkpoint setting, example tag,
   doc path) and `runner_target()` reads and validates it. The helper is `mypy --strict` (`bun run
   typecheck:python`), and its `SERVICES`/`SAMPLING` tables are read out of its source by regex from the TypeScript
   suites, so those two stay flat literals.
3. **Client.** Add the service to `services` in `model--switch.constants.ts` (this widens the
   `Service` union every `Preset` carries) and add a dispatch branch in `model--switch.ts`.
4. **Menu.** Add a `CodingModel[]` in `model--switch.coding.ts`.
5. **Tests.** Teach the helper test's service-map assertion and the client dispatch test about the
   new service (`model--switch.helper.test.ts`, `model--switch.test.ts`).
6. **Docs** (`content/setup.md`, `scripts/README.md`) **+ CHANGELOG.**

## The engine capability gate

**A model can be perfectly wired and still fail to load, because the installed engine is too old.** This is the
recurring failure the runbook exists to prevent, and the GSQ-RCO incident is its clearest case: the pack's experts use
IQ2_XXS/IQ3_S codecs the installed Strata engine (component `0.1.74`) has no GPU kernels for, so `strata generate`
exits with

```
strata generate: layer 0's experts are IQ2_XXS/IQ3_S (ggml types 16/21), which this engine has no GPU kernels for
```

the unit dies, and the switch reports `strata.service stopped during startup`. The fix was an engine
update to `0.1.83`, which carries the codecs added in `708f480a1` (v0.2.30).

**Before adding or switching to a Strata model, check the engine:**

```
ssh ai-b60 'cd /models/Strata/terminal && .venv/bin/python strata.py update --check'
```

If the pack needs a newer engine than is installed, update first with `bun run update:engine:strata` — it
stops the serving services, saves a rollback state, swaps the engine and starts the services again — or record
the floor; do not discover it from a dead unit at switch time.

**Record the floor as data, not only prose.** The registry entry's `requires: { component,
minVersion, why }` is the typed answer to "what engine does this model need"; the registry test
asserts the GSQ pack declares `0.1.83`. The switch client reads this field as a preflight: before
any unit is rewritten it lists the installed engine versions for the component over SSH and refuses
with `bun run update:engine:strata` when the newest installed one is below the floor, so the
failure names the fix instead of dying as "strata.service stopped during startup".

**Never update an engine while a model may be loaded.** The `strata_control/engine_update.py` rule:
an engine update never starts by itself while a model is loaded. `strata update` test-starts the new
engine, and its `serving_now()` only sees Strata-managed activity — it is blind to a non-Strata
server such as `xe-serve` holding port `8080`. So `bun run update:engine:strata` stops every service
the root helper manages before it works and starts the ones that were running again afterwards;
a stray process outside those units still has to be found by hand, and stopping a server other
work depends on is the owner's decision.

**Every engine gets a command, never a hand-typed SSH sequence.** `update:engine:strata`,
`update:engine:llama`, `update:engine:xenithium` and `update:engine:xe-serve` are the four; a fifth engine needs
its own. `bun run update:engine:xe-serve -- --check` is the read-only probe for "is the floor met?", and
`rollback:engine:xe-serve` restores the saved binary **and kernel pack** without rebuilding. The ordering it uses is
the one that cost the box on 2026-12-21: copy the rollback state first, stop the units, build, verify, restart in a
`finally`. A source build writes over the file the runners exec, so a unit started mid-build dies with
`No such file or directory` and exit 127 — the window must be impossible to leave open.

## The wiring checklist

The part that gets forgotten. Every row is a place that must agree; tick each one.

| Change | Client | Helper | Server files | Docs |
|---|---|---|---|---|
| Strata model | registry entry (+ preset) | `TAG`, if a new family | `run-<tag>.sh`, `strata-<tag>.json`, weights | setup.md, CHANGELOG |
| xenithium / xe-serve / arcis model | menu row | none — `RUNNER_TAG` is generic | `run-<tag>.sh` | setup.md, CHANGELOG |
| llama.cpp model | preset + profile yml sampling | none | GGUF in `/models` | setup.md, CHANGELOG |
| New engine | `services` + dispatch + menu | `SERVICES` + `select()` branch | unit, sudoers | setup.md, scripts/README, CHANGELOG |
| New context rung | `contextSizes` | `CONTEXTS` | — | — |
| New llama flag set | preset `profile` | `PROFILES` | — | CHANGELOG |

## Testing without a GPU

Nothing here runs on the dev machine; the scripts drive the server over SSH. But the switch logic is
testable offline, and you should use it:

- `bun test scripts/model--switch/` — client unit tests, the registry tests, and the helper tests.
  The helper tests run the **real** Python helper functions through
  `scripts/helper/helper.executor.py` (one process per request) against a temp tree with systemd,
  the journal and `/models` patched out, so tag validation, unit rewriting, profile injection and
  the readiness wait are all covered without a server.
- `bun run typecheck` — `tsc --noEmit`.
- The registry test asserts every Strata tag fullmatches the helper's `TAG`, so the client and the
  helper cannot drift on tag shape.

What the tests cannot cover: whether the engine actually **loads** the pack (that needs the real GPU
and a new enough engine), and whether the weights/config on the server are correct. Those are the
two things you verify on the server — and the two that have bitten.

## Failure-mode catalogue

Real incidents, and how each is — or now is — caught:

- **Engine too old for the pack** (GSQ-RCO, 2026-12-17): wired perfectly, but `0.1.74` lacked the
  codecs. → the capability gate above; the registry `requires` field, which the client now checks as a preflight
  before any unit is rewritten.
- **Tag/config drift**: the client builds a tag the helper's `TAG` rejects, or the helper accepts it
  but `run-<tag>.sh`/`strata-<tag>.json` is absent. → the registry TAG-fullmatch test; the helper's
  `FileNotFoundError`; `every service the client names exists in the root helper`.
- **Family:quant mismatch**: `--model=qwen:IQ3_XXS` (wrong pairing). Once three ad-hoc cross-checks;
  now `strataModelFor` refuses any spec not in the registry, listing the known ones.
- **Path/prefix drift**: `/work/...` vs `/models/Strata-data/...` in a config or runner. → configs
  are rewritten to host paths and the runner is `terminal/serve/server.py`; mirror the working
  config's shape exactly.
- **Context rung without files**: a ladder size where only one of the two Strata files exists. → the
  switch's `-ctxNNN` step raises on an incomplete variant; the menu offers only installed rungs.
- **KV does not fit**: Inkling at 131K crashes the engine (not a missing file). → the registry
  `maxContext`; the switch refuses before SSH.
- **A flag the installed engine rejects** (Muse Glimmer on xe-serve, 2026-12-20): the runner passed
  `--kv-quant int4`, which `main.cpp` validates against a per-family whitelist, so the unit exited 1 before it
  loaded any weights. → nothing in this repo catches it. Since 2026-12-21 `wait_service` appends the unit's journal
  error lines to its own message (`unit_failures`/`stopped_during_startup`), so the reason arrives with the exit code;
  keep runner flags to what the *installed* engine accepts — not what upstream's newest release would accept.
- **Prose in a runner hijacks a setting**: `runner_setting()` is `re.search(r"\bNAME=([^\s#'\"]+)")` over the whole
  file and takes the **first** match, comments included, so a comment writing `XES_MAX_CONTEXT=262144` becomes the
  ceiling the helper enforces. → keep `NAME=value` out of runner comments (write "lift XES_MAX_CONTEXT to 262144"),
  and check what the helper reports when a switch behaves oddly.
- **Profile flag leakage**: a preset names a `profile` the helper does not define. → the helper
  refuses unknown profiles; `PROFILES` is the only source and `model--switch.preset.yml` the only client-side
  reference.

- **Readiness wait demands a /health a fork never carries** (b-line, 2026-12-26): b-line is a Xenithium fork whose
  `/health` is a bare 200; `wait_service` early-returned on the `/v1/models` listing for xenithium, xe-serve and
  inferzero but let b-line fall through to the health branch, so the switch waited out its 600 s on a server the
  journal showed serving 59 s in, then killed the unit and restored the previous one. → the listing-only tuple in
  `wait_service` names every engine whose readiness is the listing alone; a fork added later joins it (or ships a
  `/health` carrying `loaded`), pinned by a helper test. The same switch's client half died one layer later —
  `checkModel` probed the fork's bare `/health` and `smokeEffort` sent the fork's Muse template a
  `reasoning_effort` of `none`, which its `chat_muse.cc` 400s, and its Muse template opens a think block the
  engine only closes on `</think>` — an effort field leaves `content` empty (HTTP 200 with empty content is what
  the response check caught); the client's health-skip list and the one `smokeFields` knob name the fork too,
  pinned by a `smokeFields` test.

## Code map

| File | Responsibility |
|---|---|
| `scripts/model--switch/model--switch.registry.ts` | **Single source of truth** for Strata models: spec→tag, contexts, hardware ceiling, engine floor. |
| `scripts/model--switch/model--switch.ts` | Switch client: arg parsing, per-service dispatch, SSH to the helper, VS Code/.env updates. |
| `scripts/model--switch/model--switch.coding.ts` | `switch:coding` menu; derives Strata from the registry and llama from presets, tag engines hand-written. |
| `scripts/model--switch/model--switch.constants.ts` | `contextSizes`, `preferredContext`, `services`, the `Service` union. |
| `scripts/model--switch/model--switch.preset.yml` | llama.cpp presets (and the Strata presets behind `--preset=`). |
| `profiles/llama/<model>.yml` | Per-model llama.cpp sampling flags (`gguf` + `sampling`). |
| `server/usr/local/sbin/llama-model-switch` | Root helper (authority): `SERVICES`, `TAG`, `RUNNER_TAG`, `CONTEXTS`, `PROFILES`, `SAMPLING`, `SYCL_KNOBS`, `select()`. |
| `server/etc/systemd/system/*.service` | Unit baselines; the helper rewrites `ExecStart` at runtime. |
| `scripts/helper/helper.ts` + `helper.executor.py` | The offline harness that runs helper functions in tests. |
| `.agents/skills/adding-new-engines-or-models/SKILL.md` | This skill. |