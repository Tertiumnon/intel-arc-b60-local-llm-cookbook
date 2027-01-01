# Scripts

Run everything from the repository root with `bun run <name>`. Settings come from
the root `.env` (copy `.env.example`).

| Command | What it does |
|---|---|
| `switch:list` | List llama presets with their measured note and whether the exact setting ran on the B60 |
| `switch:coding` | Choose an engine, a model (MTP / expert-cache variants carry their measured remark) and a context; prints what it is about to switch to and warns when that rung was never measured |
| `switch --service=strata --model=qwen4:UD-Q4_K_XL` | Switch to Strata; add `--context=131072` unless the installed base config already has that `--max-context` |
| `switch --service=strata --model=inkling-2-mini:SQ-20` | Switch to installed Inkling SQ-20 on Strata (65K is the only installed context) |
| `switch --service=xenithium --model=RUNNER_TAG` | Switch to an installed Xenithium runner (experimental, unmeasured) |
| `test:speed` | Speed test on the served model |
| `test:quality` | Quality tasks at the reasoning levels this model is known to accept (low + medium for Terse Coder; one pass without an effort level elsewhere) |
| `update:model:qwen-image`, `update:model:z-image` | Download image models to the server |
| `image:start` | Start ComfyUI for image generation (stops the language model) |
| `update:model:hunyuan3d`, `3d:start` | Download Hunyuan3D 2.1 and start its ComfyUI |
| `switch:tts`, `tts "text"` | Serve the Qwen3-TTS speech model, then speak text into `audio/` |
| `image "prompt"` | Generate an image into `images/` |
| `image:test` | One timed image per fantasy prompt, logged to `test-results/image-runs.jsonl` |
| `pi` | Point the Pi coding agent at the served model |
| `playwright` | Give Pi a Playwright MCP browser (headed Chromium, persistent profile) |
| `delete` | List or delete model files on the server (dry run by default) |
| `versions` | Read-only: what each engine has installed and what is newest upstream |
| `install:check` | Read-only survey of the server for this cookbook: hardware, prerequisites, installed components, fit notes for different hardware |
| `install:units` | Install the mirrored systemd unit baselines that are missing, adapted to this host's user and render GID (`-- --apply` to install) |
| `update:engine:strata`, `rollback:engine:strata` | Move Strata to the newest release, or put back the previous one |
| `update:engine:llama`, `rollback:engine:llama` | Pull the newest llama.cpp SYCL image, or restore the one before it |
| `update:engine:xenithium` | Move the Xenithium checkout to a newer release tag |
| `update:engine:inferzero`, `rollback:engine:inferzero` | Move inferzero to a release tarball (or put back the previous `current` target) |

Every run logs to `test-results/runs.jsonl`, one line per test, with the endpoint,
model, context, output cap, and reasoning level.

## SYCL tuning (`tune:*`)

`bun run tune:list` prints every Intel SYCL switch, what the live `llama-cpp.service` passes right now, and the value
upstream builds with when nothing is set. Each knob then has its own command:

| Command | Sets | Upstream default |
|---|---|---|
| `bun run tune:sparsefa` | `GGML_SYCL_SPARSE_FA=1` | `0` |
| `bun run tune:mmid` | `GGML_SYCL_MMID_SCHED=3` | `1` |
| `bun run tune:gather` | `GGML_SYCL_XMX_GATHER_TYPES=0` | every bit set |
| `bun run tune:esimd` | `GGML_SYCL_ENABLE_XMX_ESIMD=0` | `1` |
| `bun run tune:graph` | `GGML_SYCL_ENABLE_GRAPH=1` | `0`, experimental |
| `bun run tune:set -- sparsefa=1` | any knob at a value the helper allows | — |
| `bun run tune:unset -- sparsefa` | back to the upstream default for one knob | — |
| `bun run tune:reset` | remove all of them | — |

The switches become `-e NAME=VALUE` arguments on the Docker command inside `llama-cpp.service`, written only by
`/usr/local/sbin/llama-model-switch --sycl ...`. The client cannot add a switch or a value the helper's table does not
allow, so `tune:set` fails with the valid names instead of touching the unit. Every write takes a timestamped backup
next to the unit and restores it if the install step fails; `bun run install:server --apply` refuses files with CRLF
line endings, which would break the helper's shebang on Linux.

Nothing is restarted and no model is loaded: the running server keeps what it has, and the next `switch:coding` picks
the unit up again with the switches still on it, because a model switch never strips them. **None of these switches has
been measured on this B60**, so treat each as a hypothesis - set one, measure at 131,072 context, then `tune:reset`
before trying another. Defaults are quoted from ggml-org/llama.cpp `docs/backend/SYCL.md`, read on 2026-12-14 at v1.1.1.

Run the helper's cases with the rest of the suite after changing its knob table: `bun test scripts/engine--tune`.

## The whole evening in one command (`suite`)

`bun run suite` does the update, the switches and the measurements in order and saves everything. The plan is data:
`profiles/benchmark--suite.matrix.yml`, one entry per configuration.

```bash
bun run suite:dry                                  # print the plan, touch nothing
bun run suite                                      # confirm, update engines, then every entry
bun run suite -- --only=qwen4-baseline,qwen4-mmid   # a subset
bun run suite -- --no-updates                       # measure only
bun run suite -- --matrix=plans/mine.json           # your own plan
bun run suite -- --keep-going                       # survive a failing entry
bun run suite -- --resume                           # continue the newest run; finished rows are copied, not repeated
bun run suite -- --resume=test-results/suite/<ts>   # continue a specific earlier run
```

Per entry the runner: clears every SYCL switch, sets the ones the entry names (skipped for Strata and Xenithium, which
do not read `GGML_SYCL_*`), switches to the preset with `model--switch.ts`, runs the speed test with
`SPEED_TEST_MODEL` emptied so it measures whatever just came up instead of a stale `.env` value, then the quality
suite if the entry asks for it. Each entry's appended `test-results/runs.jsonl` lines are folded into that row.

Results land in `test-results/suite/<timestamp>/`: `results.md` (one table row per configuration: decode tok/s, TTFT,
prefill, quality pass count, status), `results.json` (the same plus every raw run line and each command's exit code)
and `plan.json`. The sub-commands keep their own copies under `test-results/`.

Guards, in the order they fire:

- every matrix entry is checked against `model--switch.preset.yml` before anything runs — an unknown preset, a context that does not
  match the preset, a knob name outside the helper's table or an entry that measures nothing stops the run at once;
- `install:server` must report no drift, because a stale root helper does not know the current knob names;
- it will not ask you in a non-interactive shell, so pipe it or pass `--yes`;
- a failing measure step ends the run unless `--keep-going`; update failures are recorded and the measurements continue,
  since the versions snapshots show what actually moved.

`--resume` starts a new folder whose report begins with the rows it copied (the header names the source folder and the
copy is marked in `results.json` as `resumedFrom`). A row is only reused when its preset, context and every SYCL switch
are identical to what the matrix entry asks for, and only rows with status `done` qualify - so a failed or half-measured
configuration always runs again. The update phase is skipped, because a new engine build would invalidate the copied
numbers. Pair it with `--only=` or a smaller matrix to finish one part of the evening.

Nothing here is measured yet: the shipped matrix is the plan from [plans/todo.md](../plans/todo.md), and its first real
run is what fills `content/results.md`. Tests for the plan handling: `bun test scripts/benchmark--suite`.

## Engine versions and updates

`bun run versions` only reads: git tags on the server, the Strata CLI and its signed update feed,
Docker image metadata, and GitHub release pages. It changes nothing and touches no service.

```
Strata source checkout v0.2.28 at /models/Strata
Strata      app + source     0.2.28 -> 0.2.31   UPDATE
Strata      Control          0.1.75.0 -> 0.1.80   UPDATE
Strata      inkling2 engine  0.1.70 -> 0.1.73   UPDATE
Strata      q4_lite engine   0.1.74 -> 0.1.79   UPDATE
llama.cpp   image       built 2026-12-05; newest upstream v1.1.1 (2026-12-04)
Xenithium   source      b088533 2026-12-08; origin/master is 58d83c2; newest release v0.2.0 (2026-12-14)   UPDATE
```

**Strata.** `/models/Strata` is a Git clone, so `update:engine:strata` fast-forwards its `main` branch to origin and runs
`./setup.sh --update`. It follows the branch rather than pinning a tag because upstream's updater refuses a detached
HEAD - checking out a tag on 2026-12-14 moved the source to v0.2.31 while the venv stayed on 0.2.28, which is what
`checkoutBranch` fixes. Before that it copies the current tag, the installed
engine list and every `strata-*.json` / `run-*.sh` into
`/models/Strata/.cookbook-rollback/<timestamp>/`; `rollback:engine:strata` restores exactly that and then
runs `strata components rollback` to switch the engine back. The engine swap test-starts on port 8080, so
`update:engine:strata` stops every service the root helper manages before it works and starts the ones
that were running again afterwards; `rollback:engine:strata` restarts nothing.

**llama.cpp.** The unit runs `ghcr.io/ggml-org/llama.cpp:server-intel` by tag. `update:engine:llama`
re-tags the current image as `:previous-server-intel` and pulls the new one; a running container is
untouched, and the new build is used at the next `switch:coding`. `rollback:engine:llama` puts the previous
tag back. Only one generation of "previous" is kept.

**Xenithium.** There is no prebuilt binary, so `update:engine:xenithium` only moves the checkout and prints
the throttled image rebuild from [content/setup.md](../content/setup.md#8-xenithium-experimental).
Pass `-- --tag=v0.2.0` to pin a specific release instead of the newest. Pass `-- --ref=96` (or any
tag, branch or commit) to move to pre-release work the release feed cannot name, such as the head of a
pull request; the PR head is fetched from the base repository as `refs/pull/N/head`.

## First run on a server (`install:check`, `install:units`)

Before the switch setup below, survey the host you are about to prepare:

```bash
bun run install:check
```

Read-only: it reports the hardware (reusing the model switch's detector), the render group GID, Docker and
its store, the storage mount, passwordless sudo, the root helper, the unit baselines, the cookbook images
and the model directories, then prints fit notes for hardware that is not the reference 24 GB card and the
next command for everything missing. Exit code is 1 only when something blocks the cookbook entirely (no
Intel GPU, no `/dev/dri`, no Docker); missing components are expected before the first install and are
reported as next steps.

```bash
bun run install:units            # dry run: which mirrored unit baselines are missing
bun run install:units -- --apply # install the missing ones; nothing is enabled or started
```

`install:units` installs only the units that are missing - a unit that exists is never touched, because the
switch helper rewrites the live copy. The mirrored templates carry the reference host's service user (`ai`)
and render group GID (`109`); the installed copies are adapted to this host's. Units install disabled, and
their `ExecStart` points at a runner that does not exist yet - the first `switch:*` writes it.

## Switch setup (once)

Run in Windows PowerShell, replacing the host and user with yours:

```powershell
ssh-keygen -t ed25519 -f "$HOME\.ssh\ai-b60" -N ''
Get-Content "$HOME\.ssh\ai-b60.pub" | ssh user@server 'umask 077; mkdir -p ~/.ssh; cat >> ~/.ssh/authorized_keys'
```

Add to `$HOME\.ssh\config`:

```sshconfig
Host ai-b60
    HostName your-server-host
    User your-server-user
    IdentityFile ~/.ssh/ai-b60
    IdentitiesOnly yes
```

Install the helper and allow only that command without a password:

```powershell
scp server/usr/local/sbin/llama-model-switch ai-b60:/tmp/llama-model-switch
ssh -t ai-b60 'sudo install -o root -g root -m 755 /tmp/llama-model-switch /usr/local/sbin/llama-model-switch'
ssh -t ai-b60 'printf "%s ALL=(root) NOPASSWD: /usr/local/sbin/llama-model-switch\n" "$USER" | sudo tee /etc/sudoers.d/llama-model-switch >/dev/null && sudo chmod 440 /etc/sudoers.d/llama-model-switch && sudo visudo -cf /etc/sudoers.d/llama-model-switch'
ssh -o BatchMode=yes ai-b60 id -un
```

Set `AI_SSH_HOST=ai-b60` in `.env`.

## switch

Presets are in [model--switch/model--switch.preset.yml](../profiles/model--switch.preset.yml): model file,
context, MTP on or off, whether the exact setting was tested, and optionally `params`.

```bash
bun run switch --preset=NAME             # run a llama preset by name
bun run switch --service=strata --model=qwen4:UD-Q4_K_XL
bun run switch --service=xenithium --model=qwen4-35b-a3b-w4a16
bun run switch --service=openvino --model=OpenVINO/<repo>   # no default pack any more
```

A switch stops the service that currently holds port 8080. Never run it while another session is using the
GPU; install and set up Xenithium by hand first, see
[content/setup.md](../content/setup.md#8-xenithium-experimental).

A preset sets context, MTP, the model and optionally a helper `profile`. KV cache type and sampling stay as the
server's unit file has them. A profile is a fixed flag set defined in the root helper (`PROFILES`); presets name one
with `"profile": "qwen4"`, and `--profile=NAME` overrides it on the command line. The helper rejects any name it does
define, so a client cannot widen what a switch injects. A switch clears the previous profile's flags before adding its
own, so a preset without a profile really starts from the plain unit — otherwise `--moe-cache-mib` from a Qwen4
measurement would break the next non-MoE model. If a switched-to server crash-loops, the helper reports the journal's
last error lines and rolls back instead of waiting out its 360 second readiness timeout. For a new model, add an entry
to `model--switch.preset.yml`.

Each switch also writes `dist/vscode.json` (the VS Code provider) and `dist/pi.json`
(for the Pi coding agent). Both have a placeholder key.

`params` are the **request fields** the switch puts on every completion for that preset, and they end up in
`dist/pi.json` as `samplingParams`. They exist because per-profile sampling only covers
llama.cpp: those are server flags keyed by GGUF basename, while arcis/b70-serve takes its sampling from the
checkpoint's `generation_config.json` and prints `temperature 1.00, top-p 0.95, top-k 20` at startup. Allowed names and
ranges are in [model--switch.params.ts](../profiles/model--switch.params.ts) - `temperature`, `top_p`, `top_k`,
`min_p`, `presence_penalty`, `frequency_penalty`, `repeat_penalty`, `thinking_budget_tokens`, `reasoning_effort` -
and anything else is refused before SSH, because a field an engine silently ignores would look like a measurement.
An arcis switch with no preset still sends `thinking_budget_tokens: 8192`; no other engine sends anything by default.

## pi

```bash
bun run pi                               # writes ~/.pi/agent/models.json from the live server
pi --provider arc-b60                    # or arc-b60--{engine} when /models names the engine
```

The entry's display name (and the provider key, when the engine is known) follows the shared
`{server}--{engine}--{author}--{model}--{quantization}` scheme, e.g.
`arc-b60--llama--unsloth--Qwen4-35B-A3B--UD-IQ4_XS`; the `id` stays the server's own `/models` id.

Reads `AI_API_URL` and `AI_API_KEY` from `.env`, takes the loaded model and context
from `/models`, and merges it into `models.json` — previously written models and other
providers are kept, only the served model's entry is replaced (and it becomes the default).
The previous file is kept as `models.json.previous`.

The switch also writes one VS Code provider per service (`arc-b60--llama`,
`arc-b60--strata`, `arc-b60--openvino`), so entries do not build up.

## opencode

```bash
bun run opencode                         # writes ~/.config/opencode/opencode.json from the live server
opencode
```

Same display-name scheme as Pi: the served model is merged into `opencode.json` under a
`arc-b60--{engine}` provider (or `arc-b60` when `/models` names no engine), becomes the default
`model`, and other providers are kept.

## test:speed

```bash
bun run test:speed                 # uses SPEED_TEST_* from .env
SPEED_TEST_ITERATIONS=5 SPEED_TEST_MAX_TOKENS=2048 bun run test:speed
bun run test:speed -- --no-reasoning
```

| Variable | Default | Meaning |
|---|---|---|
| `SPEED_TEST_ITERATIONS` | 3 | measured runs |
| `SPEED_TEST_MAX_TOKENS` | 256 | output cap |
| `SPEED_TEST_TEMPERATURE` | (unset) | temperature; unset leaves the field out of the request and the server's own default applies - the recommended sampling the switch installs from the model profile |
| `SPEED_TEST_PROMPT` | sort function | prompt |
| `SPEED_TEST_TIMEOUT_MS` | 120000 | per-request timeout |

Output: `test-results/<model>/<timestamp>.json`, a row in `test-results/test-results.md`,
and a line in `runs.jsonl`. If every run hits the output cap, the reply was cut off.
The header and the saved run carry the server's loaded context from the `/models` metadata; below the
131,072 benchmark rung the output says the run is a diagnostic allocation, not the documented one.

## test:quality

The [quality tasks](../profiles/model--quality.task.yml) check TypeScript and commit messages.
Code answers run on the AI server in a network-disabled, resource-limited Docker
container with no host mounts, under Bun, so the answers and the fixtures stay
TypeScript and are imported as they are. Install the pinned image on the server before running:

```bash
ssh YOUR_SSH_ALIAS 'docker pull oven/bun@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b'
bun run test:quality             # all nine tasks; low and medium; 16384 output tokens
bun run test:quality --group=complex --efforts=low
bun run test:quality --group=medium --context=49152   # pad the prompts; the default fills the rung
```

The run fills whatever context allocation the server loaded and prints it; below the 131,072 benchmark rung it
says so, because the ladder documents smaller rungs as diagnostics, not benchmarks. Sampling is the harness's
own fixed baseline - identical seed and penalties on every engine, which is what makes cross-model scores
comparable - with per-model deviations from the model's upstream generation config in
[profiles/model--quality.sampling.yml](../profiles/model--quality.sampling.yml). That baseline is deliberately
not the recommended serving sampling; the switch installs the latter on the server for live use.

The suite ships **three tasks per tier** - `easy`, `medium` and `complex` - and every task in it has passed on the real
server (see [content/results.md](../content/results.md)); that is why it is nine tasks and not the 172 the importer
can add. `--group` selects one tier (`easy`, `medium`, `complex`), `--limit=1..3` takes a prefix of the complex tier,
and `bun test scripts/model--quality` fails when the file stops holding three tasks per tier. No task ships in the
`long` or `sourced` groups today, so `--group=long` and `--group=sourced` report no match until one is added back; the
padding machinery and `bun run tasks:import` still work for them.

The default output cap is 16,384 tokens. It only binds when a model runs away, and it is set above the largest answer
any task here has needed, so a bare invocation cannot record an incomplete row: the retired `complex-ttl-cache` needed
9,714 tokens, and an 8,192 default truncated it on three engines. The cap is recorded per run, and a task that still
hits it says which number to raise.

Use a coding model with at least 49,152 allocated context tokens. `--context` is the long prompt content target, and
when it is not passed the default fills the allocation the server reports (131,072 allocation → a 114,432-token
prompt), so a padded run uses the whole rung instead of a fixed figure that leaves most of it untested. On an engine
with a tokenizer endpoint (llama.cpp, Strata) the padding is found by a binary search over character sizes, counted
exactly and cheaply. Engines without one (arcis, xe-serve) are asked for their own length instead: one one-token
completion per probe reports `usage.prompt_tokens`, the runner estimates the size from that rate and walks onto the
target in at most six more probes, and the recorded figure is the engine's own count. The filler's density rises with
length, so the estimate starts at half the target and grows; a probe the engine refuses as too large is shrunk and
retried rather than failing the run. The walk is proportional, so it approaches the target from above and needs
several passes; giving up early reports a target the runner had essentially reached. The runner reserves additional
chat-template space and checks the output cap.
Reasoning levels are checked against [`model--quality.reasoning.ts`](./model--quality/model--quality.reasoning.ts),
which lists what each served model's chat template is **known** to accept on this B60. A level a model does not have
is never sent: Terse Coder runs at low and medium, Qwen4-35B-A3B on Xenithium at none/low/high/xhigh (medium is
the high instruction there, so it is not listed), while the Qwen3.8 builds and Inkling have no verified level and
their run collapses to a single pass with `reasoning_effort` left out entirely (recorded as `unspecified`). That avoids the worst outcome — a "medium" row that was really a non-thinking answer. Ask for a level
nothing accepts and the run fails before switching anything, naming the accepted list. Verify a template by hand, then
move that entry from `null` to its levels. Since 2026-12-15 the answer and its checks are evaluated in one `node:vm` realm, so an answer that asks
"is this a plain object?" is compared against the objects the checks build. Before that the two lived in separate
realms, that comparison was always false, and every answer of that shape was recorded as failing.
Pass, fail,
incomplete and request/sandbox error are reported separately. Responses and
reasoning are saved in a uniquely named, gitignored `test-results/quality/` file;
partial runs retain their current task. Avoid sharing these files without review.

Suite version 3 records explicit sampling settings and strengthens the checks and supplies long-task fixtures, so its
scores are not directly comparable to earlier results. `repeated-lines` counts only lines of at least 40 characters, so
repetitive generated code no longer trips it. Functional checks cannot
prove complexity claims. The tracked
[agent benchmark fixtures](../profiles/model--quality.agent.yml) contain
the earlier Pi batch and board prompts, starting files, and separate hidden
checks; keep hidden checks outside the agent workspace and execute generated code
only in an appropriately isolated environment.

## Comparing coding models

Run the same three complex checks across the coding choices still on the server (Strata Qwen4 UD-Q4_K_XL, llama.cpp
Terse Coder and Qwen4, A3B choices):

```bash
bun run test:quality:ctx64k:complex:all-models
bun run test:quality:ctx64k:complex:all-models --limit=1 --models=qwen4
bun run test:quality:ctx64k:complex:all-models --effort=medium --temperature=0.6
```

The served ladder is 32K/64K/128K/256K; the menu marks **128K as the recommended rung** because every real task
here is large, and the smaller rungs exist to find where a model stops loading. Each allocation needs its prompt target:

```bash
bun run test:quality:ctx64k:complex:all-models      # allocation 65536,  48,896 prompt tokens
bun run test:quality:ctx128k:complex:all-models     # allocation 131072, 114,432 prompt tokens
bun run test:quality:ctx262k:complex:all-models     # allocation 262144, 245,504 prompt tokens
```

An allocation outside that map, or one the served model does not report, fails before any model is switched.

The allocation is the whole model window, not the input length. The prompt targets above leave room for an
8,192-token answer and chat-template overhead. A model tokenizer measures each
prompt, and its actual request input count and a hash of the task fixtures are recorded. The prompt contains
small project excerpts and synthetic filler around each task: this tests a long
input, **not** an agent editing a real repository. The three tasks test interval
merging, expression parsing, and path lookup.

Each request explicitly asks for low reasoning, temperature 0.5, top-p 0.95,
top-k 20, min-p 0, repetition penalty 1, presence and frequency penalties 0,
and seed 42. Use `--effort`, `--temperature`, `--seed`, or `--max-tokens` to investigate a different
profile, and compare only matching profiles. The server may interpret or ignore
parameters differently; the saved values are requests, not proof of identical
samplers. Seed 42 does not guarantee identical output across backends. For
example, [Qwen3.8-27B recommends temperature 1.0 for thinking mode](https://huggingface.co/unsloth/Qwen3.8-27B),
while [Qwen3.5 recommends 0.6 for precise coding](https://huggingface.co/Qwen/Qwen3.5-9B).
Run a separate profile to compare those settings; none is proven best on this hardware.

`--limit=1..5` runs the first tasks, and `--models=text` filters model labels.
An unfiltered sweep may take many hours and download missing weights. The server
switches models, leaving the final attempted service active; client settings
are not updated. Run `bun run switch:coding` afterward to restore your model and
client settings. Individual answers and the comparison table (JSON and Markdown) are under ignored
`test-results/quality/`. After all selected models have been attempted, the run
replaces the latest comparison section in [results.md](../content/results.md),
including its settings, per-model table, and best completed result. A filtered
run replaces the same section and identifies its filter. Interrupted runs leave
the previous published comparison intact. Failed loads, request errors and truncated answers are
separate from failed quality checks. Historical results use other tasks and
settings. A single run is a screening result, not evidence of the best model;
repeat finalists with different seeds and include real multi-file agent work before choosing.

## delete

```bash
bun run delete                                  # list models on the server
bun run delete -- --gguf=FILE.gguf              # dry run
bun run delete -- --gguf=FILE.gguf --yes        # delete
bun run delete -- --openvino=DIR --yes
```

A model named in a live systemd unit or a Strata config is refused. The GGUF's
Hugging Face cache blob and its symlinks are removed with it.

## What goes in git

| Kind | Where | Git |
|---|---|---|
| Code, presets, quality tasks | `scripts/`, `model--switch.preset.yml`, `model--quality.task.yml` | Yes |
| Results summary and conclusions | `content/results.md`, `content/models.md` | Yes |
| Raw run logs and replies | `test-results/` (`runs.jsonl`, JSON per run, `work/`) | No, ignored |
| Server secrets and private notes | `.env`, `local-notes.md` | No, ignored |

Scripts save raw results to `test-results/`. The all-model quality comparison
updates its section of `content/results.md`; record other results there with their settings.

## image

Setup, models and tests are in [content/image_generation](../content/image_generation/INSTALL.md); 3D and speech are in [3d_generation](../content/3d_generation/INSTALL.md) and [text_to_speech](../content/text_to_speech/INSTALL.md).
