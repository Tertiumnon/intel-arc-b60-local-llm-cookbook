# Code generation: install

Coding assistant for VS Code, the Pi agent and other OpenAI-compatible clients. Default model:
**Strata Qwen4-35B-A3B UD-Q4_K_XL** at 131K context. Evidence and limitations:
[recommendations.md](../recommendations.md).

## 1. Base setup

Do [text_generation/INSTALL.md](../text_generation/INSTALL.md) first: server, `.env`, SSH alias and the
root helper. Strata needs `strata.service` as well; the mirrored baseline is in
[server/etc/systemd/system/](../../server/etc/systemd/system/). On a server you have not prepared yet,
`bun run install:check` surveys it and `bun run install:units -- --apply` installs every missing unit
baseline, adapted to this host's user and render GID (a unit that exists is never touched):

```bash
bun run install:units -- --apply
```

## 2. Install the model

```bash
bun run switch --service=strata --model=qwen4:UD-Q4_K_XL
bun run pi
```

The first Strata switch clones and builds [Strata](https://github.com/Niko1221/Strata) in `/models/Strata` and writes its config.

## 3. Options after install

Strata config is `/models/Strata/strata-qwen4-ud-q4_k_xl.json` (backups `*.before-*`). The switch sets:

| Setting | Value |
|---|---|
| Sampling | temperature 1.0, top_p 0.95, top_k 20, repeat_penalty 1.05 |
| Reasoning | `reasoning_effort` low; budget 4,096 tokens; loop recovery on |
| VS Code limits | 110,000 input, 8,192 output |

A request's own values override these defaults. Avoid `high` on long prompts.

## 4. Connect a client

- **VS Code Chat:** the switch writes the `arc-b60--strata` provider; manual steps are in [clients.md](../clients.md).
- **Pi agent:** `bun run pi`, then `pi`. Repeat setup after switching the served model.
- **Pi on the AI server:** the server user's Pi profile points to the served model. Its model ID and context are a snapshot; update `~/.pi/agent/models.json` and `settings.json` after changing the served model.
- **Other:** `AI_API_URL` and `AI_API_KEY` from `.env`.

Next: [TEST.md](./TEST.md), [USAGE.md](./USAGE.md).

## Xenithium (experimental, installed 2026-12-22)

Xenithium v0.3.1 serves Qwen4-35B-A3B int4 (Wrapzii W4A16 AutoRound, 15.5 GiB of experts on the card) from a Docker
image built from source. Measured once, at 131,072 on 2026-12-22: 690.6 tok/s mean decode with a 264–1,464 per-run
spread and 9/9 of the current quality suite —
[results](../results.md#xenithium-qwen4-35b-a3b-int4-at-131k-december-22-2026). The 262,144 rung has never been
started. Install steps and caveats are in [setup.md](../setup.md#8-xenithium-experimental).

### Muse Glimmer 1.5 30B on Xenithium (port branch, measured 2026-12-22)

The checkout moved from the `v0.3.1` tag to the head of [PR #96](https://github.com/Niluthon/Xenithium/pull/96)
(`muse-glimmer-1.5-30b`) on 2026-12-22 via `bun run update:engine:xenithium -- --ref=96`, and the image was rebuilt
from it. The port adds a `muse_glimmer` arch on the qwen35 runtime and a 50-block ViT-G/14 vision tower; it serves
the [muni501 GPTQ int4 g128 bake](https://huggingface.co/muni501/Muse-Glimmer-1.5-30B-GPTQ-Int4-G128) (20.8 GiB,
baked from `OpenUncensored/Muse-Glimmer-1.5-30B-Uncensored`) with the official DFlash-2 assistant as drafter. The
runner `/models/Xenithium/run-muse-glimmer-30b-gptq-int4.sh` carries the checkout's `docs/muse-glimmer.md` serving
recipe adapted to one card (`XEN_TP=1`, 8 slots, auto KV pool, prefix cache, 4096-token prefill chunks, int4
drafter) and to this card's memory: **vision off** — the recipe's 4.45 GiB tower reservation leaves room for only
10,432 tokens here, below the lowest rung, which is how the first switch on 2026-12-22 failed; with vision off the
131,072 KV (1.79 GiB) fits the 5.47 GiB the load leaves free. Default and ceiling 131,072. It has now been served
and measured once on this B60: the 131,072 rung loads with vision off and passes 9/9 of the current quality suite
([results](../results.md#xenithium-muse-glimmer-15-30b-at-131k-december-22-2026)); the speed run's decode figure is
a tool artifact, not a rate. The fit note in [setup.md](../setup.md#8-xenithium-experimental) carries the numbers.
The xe-serve Muse entry below (Meta's W4A8 QAT, measured drafter) stays the reference; this entry is the Xenithium
port. Details in [setup.md](../setup.md#8-xenithium-experimental).

```bash
bun run switch --service=xenithium --model=muse-glimmer-30b-gptq-int4 --context=131072
```

## xe-serve (installed 2026-12-14, measured once)

A second engine is installed beside llama.cpp and Strata: [xe-serve](https://github.com/SergiioB/xe-serve) (Apache-2.0,
C++20 on Level Zero, no Docker, no oneAPI) serving Qwen4-35B-A3B from EXL3 3.65 bpw. It has been measured twice, on
2026-12-15: **88.4 tok/s** at 65,536 with reasoning on, and **89.1 tok/s with 6/10 basic tasks at 131,072** with
reasoning off. Neither is comparable with the llama.cpp Qwen4 rows (different engine, different quant); see
[results.md](../results.md#xe-serve-qwen4-35b-exl3-at-131k-december-15-2026).

What is on the server:

| Path | What |
|---|---|
| `/models/xe-serve/source` | the checkout (`v0.18.0` since 2026-12-21), built with `./install.sh --install-bin`; 0-spill AOT kernels for `bmg_g21` |
| `~/.local/bin/xe-serve` | symlink to the build |
| `/models/xe-serve/models/Qwen4-35B-A3B-exl3-3.65` | `turboderp/Qwen4-35B-A3B-exl3` revision `3.65bpw_h5_ng8`, 15.33 GiB |
| `/models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4` | `meta-models/Muse-Glimmer-1.5-30B-INT4`, Meta's `W4A8` QAT, 15 GiB; loaded since 2026-12-21 (engine `v0.18.0`) — [below](#muse-glimmer-15-30b-on-xe-serve) |
| `/models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4-assistant` | the official DFlash-2 drafter (`DFlash2DraftModel`, fractional_q4), 1.7 GiB; installed 2026-12-21 and on the runner below |
| `/models/xe-serve/ple/ngram_lm4_row128.bin` | `SergiioB/Qwen4-35B-A3B-PLE` prompt-lookup table (LM4 variant: for hosts with ~16 GB RAM, this box has 30) |
| `/models/xe-serve/run-qwen4-35b-exl3-3.65.sh` | runner the helper points `xe-serve.service` at |
| `/models/xe-serve/run-muse-glimmer-30b-int4.sh` | the second runner, with the drafter and int4 KV |
| `/etc/systemd/system/xe-serve.service` | unit baseline, installed **disabled**; the helper rewrites its `ExecStart` |

`xe-serve inspect <dir>` reads the checkpoint without touching the GPU and prints its tier plus a per-card VRAM
estimate (EXL3-3.65: 16.67 GiB of tensors, fits a 24 GB card at 128K by its own estimate). Its `--verify-sha256` needs
a `tensor_sha256_manifest.json`, which plain EXL3 repos do not ship, so it cannot be used on this checkpoint.

To reinstall on another box: build as above, download both checkpoints, write the runner (it must `export` literal
`XES_MODEL`, `XES_SERVED_NAME`, `XES_CONTEXT` and `XES_MAX_CONTEXT` — the helper reads those), then
`bun run install:units -- --apply` for the unit baseline and `bun run install:server -- --apply` for the helper.

Switch to it, and straight back to llama.cpp, with:

```bash
bun run switch --preset=qwen4-xeserve              # 131,072; the runner refuses more (XES_MAX_CONTEXT)
bun run switch --preset=qwen4-35b                 # back to llama.cpp UD-IQ4_XS
```

The runner deliberately carries one engine, one quant, int8 KV, one slot and no drafter, so a first measurement is
comparable with the llama.cpp Qwen4 rows. Upstream's own B60 recipe adds `--mtp-weights`, `--mtp-k 3` and
`--prefill-layer-slice 2`; add those one at a time afterwards. Measuring it takes the GPU away from llama.cpp, so it is
a manual switch. `xeserve-qwen4-exl3` in
[benchmark--suite.matrix.yml](../../profiles/benchmark--suite.matrix.yml) measures it the way `qwen4-baseline` was measured — 131,072,
reasoning off, version 3 basic pass — so the re-measurement is one command instead of a hand-typed sequence:

```bash
bun run suite:dry              # prints the plan, touches nothing
bun run suite                  # switches and measures every matrix entry
```

### Muse Glimmer 1.5 30B on xe-serve

The switch and the `switch:coding` menu offer a second xe-serve model, **Muse Glimmer 1.5 30B** from
[meta-models/Muse-Glimmer-1.5-30B-INT4](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-INT4) (Apache-2.0,
Meta's exact `W4A8` QAT, 13.38 GiB LLM + 1.57 GiB of 50-layer vision weights), served by xe-serve's native
`muse_glimmer` engine. The checkpoint and its runner were installed on 2026-12-20, and one switch against them failed
that same day for a reason worth knowing; **no Muse request has been served by this engine**, so every rung it offers
is untested.

**The engine could not load it until 2026-12-21.** The Muse engine and its 0-spill kernel pack landed in xe-serve
`v0.17.0` (`v0.18.0` is the newest tag and adds Muse continuous batching and the `DFlash-2` tap fix), and this box ran
`v0.15.0-rc.4`, whose tree contains no Muse support at all. Every switch into Muse failed with the engine's own
`Unsupported model_type 'muse_glimmer' (fail-closed DNR-014)` until the engine moved. It moved on 2026-12-21 and is now
**`0.18.0`**, checked with:

```bash
bun run update:engine:xe-serve -- --check    # read-only: installed vs newest
bun run update:engine:xe-serve               # move to the newest release (-- --tag=vX.Y.Z to pin one)
bun run versions                             # installed vs newest for every engine
bun run rollback:engine:xe-serve             # put the saved binary, kernel pack and commit back
```

The update stops the serving services, copies the live binary **and its kernel pack** into
`/models/xe-serve/.cookbook-rollback/<stamp>/` first, checks the tag out, runs `./install.sh --install-bin`, verifies
`--version`, and starts whatever was running again whatever the outcome. Rollback needs no rebuild and no download.

Two things that cost an afternoon on 2026-12-21 and are now encoded in the command instead:

- **A source build writes over `build/xe-serve`, which is what `$HOME/.local/bin/xe-serve` points at.** Starting the
  unit inside that window gets `xe-serve: No such file or directory` and exit 127. The services are therefore stopped
  before the build, and the state copy happens *before* the stop so the window is only the build.
- **`main` is not a tag.** It was 11 commits ahead of `v0.18.0`, so `git pull` lands whatever `main` is that day.
  `update:engine:xe-serve` checks out the release tag, which is what `--version` can reproduce later.

The floor that matters is `>= 0.17.0`, with a kernel pack that matches the binary: `v0.17.0` and `v0.18.0` each ship a
new 0-spill pack, and `./install.sh --install-bin` builds both.

Then the checkpoint (13.38 GiB), its drafter, and the runner the helper points `xe-serve.service` at.
`HF_HUB_DISABLE_XET=1` is the lesson from the arcis download: unauthenticated Xet transfers stalled at about 1 MiB/s there.

```bash
HF_HUB_DISABLE_XET=1 ~/.local/bin/hf download meta-models/Muse-Glimmer-1.5-30B-INT4 \
  --local-dir /models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4
# the DFlash-2 assistant: 5 layers, fractional_q4, 1.63 GiB of weights (1.7 GiB on disk)
HF_HUB_DISABLE_XET=1 ~/.local/bin/hf download meta-models/Muse-Glimmer-1.5-30B-INT4-assistant \
  --local-dir /models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4-assistant
```

```bash
#!/usr/bin/env bash
set -euo pipefail
export XES_MODEL=/models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4
export XES_DFLASH=/models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4-assistant
export XES_SERVED_NAME=muse-glimmer-30b-int4
export XES_HOST=0.0.0.0
export XES_PORT=8080
export XES_CONTEXT=131072
export XES_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export XES_CONTEXT="$1"; fi
exec "$HOME/.local/bin/xe-serve" serve --model "$XES_MODEL" \
  --served-model-name "$XES_SERVED_NAME" --host "$XES_HOST" --port "$XES_PORT" \
  --max-concurrent 1 --max-seq "$XES_CONTEXT" \
  --dflash "$XES_DFLASH" --dflash-k 15 --kv-quant int4
```

installed as `/models/xe-serve/run-muse-glimmer-30b-int4.sh`, mode 0755. Both flags were added on 2026-12-21, one
change at a time, and the journal confirms the load: `kv=q4_global`, `weights=14.82GiB kv=0.78GiB`, `dflash2=on |
dflash_k=15`. `--dflash` needs the assistant directory explicitly and `--kv-quant` takes `bf16` or `int4` for Muse
only (`src/main.cpp:10740`, `:10658`); do not add `--dflash-vocab-map` — Muse uses the native target `lm_head` +
CandidateSelector, and that flag is Qwen4/Qwen3.5-only (`:10730`). Switch to it, and straight back to the EXL3 Qwen4,
with:

```bash
bun run switch --preset=muse-glimmer-xeserve    # 131,072; the runner refuses more (XES_MAX_CONTEXT)
bun run switch --preset=qwen4-xeserve           # back to Qwen4-35B EXL3
```

Check the fit without touching the GPU first — `xe-serve inspect` reads the checkpoint and prints its tier and a
per-card estimate:

```bash
~/.local/bin/xe-serve inspect /models/xe-serve/models/Muse-Glimmer-1.5-30B-INT4
```

On 2026-12-20, run against the installed `v0.15.0-rc.4`, it read the checkpoint (17 files, **15 GiB** on disk,
14.92 GiB of tensors at 8.20 effective bits per weight, `model_type: muse_glimmer`, `fractional_q4` QAT) and estimated
**BF16** KV: 8K 16.33 GiB, 32K 17.54 GiB, 128K 22.42 GiB ("fits" a 24 GB B60), 256K 28.92 GiB ("over"). So 131,072 is
the top rung on this card until int4 KV arrives, and even that leaves 0.29 GiB of headroom: **a plan, not a measured
fit**.

### The failed switch, and the rule it left behind

The first `bun run switch:coding` into this model (2026-12-20) rewrote the unit, started it, and died with
`RuntimeError: xe-serve.service stopped during startup`. That message carried no reason, because the engine's stderr
stays in the journal — `journalctl -u xe-serve.service -n 40` had it in one line:

```
Error: --kv-quant int4 is supported on Qwen4 MoE (int8, int4, manifold_2b..5b, k8v4),
Qwen3.5/3.8 hybrid (int8) and Llama/Qwen dense (int8) only (got model_type=muse_glimmer)
```

The first runner passed `--kv-quant int4`, copied from upstream's newest-release recipe. The installed `v0.15.0-rc.4`
validates that flag against a per-family whitelist (`src/main.cpp:7580`) and exits 1 before it loads any weights, so
the unit never came up. The flag is gone from the runner and the `262,144` rung it was there to unlock goes with it.
**A runner carries only flags the *installed* engine accepts.** A switch failure now carries the journal lines with it
(`stopped_during_startup()` in the root helper), so the reason arrives in the same error as the exit code instead of
having to be fetched by hand — that is what three repeats of this failure cost before it was fixed on 2026-12-21.

### What the drafter changed (measured 2026-12-21)

`bun run test:speed` (256-token cap, reasoning on, 3 measured runs + warm-up) at 131,072:

| | TTFT | gen tok/s | overall tok/s | prefill |
|---|---:|---:|---:|---:|
| serial, BF16 KV | 404–408 ms | **26.39** | 25.33 | 1,507.33 |
| DFlash-2 K=15, int4 KV | 356–375 ms | **87.44** | 77.80 | 1,452.54 |

The drafter is a 3.3× on the same checkpoint on the same card, and the number lands on Qwen4's 89.0. That is not a
quantization win — the checkpoint did not change. A dense 30B reads ~14.4 GB of weights per token, so 26.39 was already
83% of the card's 456 GB/s peak (upstream's own 1× B70 serial figure is 35.58 tok/s at 608 GB/s, and 35.58 × 456/608
= 26.7); there was nothing to find by re-quantizing. Speculative decoding is the only thing that moves tokens per
second for a bandwidth-bound dense model, because the drafter's 1.63 GiB is read once per block of accepted tokens
instead of once per token. The acceptance varies by content (83.89 / 92.46 / 85.97 across the three runs), which is
why the serial number was so steady and this one is not.

`xeserve-muse-glimmer` in
[benchmark--suite.matrix.yml](../../profiles/benchmark--suite.matrix.yml) measures it the way
`xeserve-qwen4-exl3` was measured — 131,072, reasoning off — so the comparison is one command.
## Intel Arc inference server (arcis)

A third engine, [urakozz/intel-arc-inference-server](https://github.com/urakozz/intel-arc-inference-server)
(AGPL-3.0, hand-written Level Zero kernels, no PyTorch or vLLM underneath), serving Qwen4-35B-A3B from upstream's
int4 g64 AutoRound export and Muse Glimmer 1.5 30B from the official INT4 QAT checkpoint. **Moved to 1.14.1-bmg-g21
on 2026-12-26** (`bun run update:engine:arcis`, newest upstream; 1.14.0-bmg-g21 arrived 2026-12-25 and 1.9.1 stays
pulled, so `bun run rollback:engine:arcis` needs no network). At 1.14.0 the hardware check names this card
`{0xE211, "Intel Arc Pro B60", CardSupport::Full}` — the old `ALLOW_B60_EXPERIMENT=1` gate (B65 kernels, an
experimental print) is gone from the tree, and `-bmg-g21` is the build upstream publishes for this card. Upstream's
published figures are 32.5 GB-card figures; this card has **23.91 GiB usable**, so the first question is not speed but which
context the memory planner accepts at all. Both rows are measured on 1.14.1 (Qwen4 at 131,072 with the drafter, Muse at
131,072 and loading at 262,144).

What is on the server:

| Path | What |
|---|---|
| Docker image `urakozz/intel-arc-inference-server:1.14.1-bmg-g21` | kernels precompiled; entrypoint `/opt/b70/build/src/cli/b70-serve`; `1.14.0` and `1.9.1` stay pulled for rollback |
| `/models/.hf-cache/hub/models--urakozz--Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ` | 43 int4 g64 shards plus the 20.8 GB `ple-int8/` n-gram table, 37 GB on disk |
| `/models/.hf-cache/hub/models--urakozz--Qwen4-35B-A3B-DFlash2-W4A16-g64-AutoRound` | the 0.4 GB DFlash 2 drafter, which `--spec auto` picks up from the cache |
| `/models/.hf-cache/hub/models--meta-models--Muse-Glimmer-1.5-30B-INT4` | the official Muse Glimmer 1.5 30B INT4 QAT checkpoint (Apache-2.0), ~16 GB in 4 safetensors shards, downloaded 2026-12-25 |
| `/models/.hf-cache/hub/models--meta-models--Muse-Glimmer-1.5-30B-INT4-assistant` | the 1.7 GB DFlash-2 drafter, which `--spec auto` picks up from the cache; downloaded 2026-12-26 |
| `/models/arcis/run-qwen4-35b-w4a16.sh` | runner the helper points `arcis.service` at |
| `/models/arcis/run-muse-glimmer-30b-int4.sh` | the Muse Glimmer runner, same shape, no `--kv-cache` (Muse refuses it) |
| `/models/arcis/.cookbook-rollback/` | the image tag an update replaced; `bun run rollback:engine:arcis` restores it |
| `/etc/systemd/system/arcis.service` | unit baseline, installed **disabled**; the helper rewrites its `ExecStart` |

The engine never downloads anything itself, so the checkpoints are fetched first with the `hf` CLI already on the box
(`~/.local/bin/hf`, cache `/models/.hf-cache/hub`). Both downloads ran with the stored Hub token and
`HF_HUB_DISABLE_XET=1`: unauthenticated Xet transfers stalled at about 1 MiB/s and the plain CDN path ran at 10 MiB/s.
The whole thing took about 55 minutes and lands **37 GB** — the 22.4 GB figure is the sum of the shard sizes, while
`ple-int8/` is 20,800,410,012 bytes across 18 files. Re-running the same `hf download` afterwards is the check that
nothing is missing: it verified all 43 shards, all 18 n-gram files and no dangling symlink on 2026-12-15. Stale
`*.incomplete` blobs from the interrupted first attempt can stay; the CLI ignores them once the real blob is there.

To reinstall on another box:

```bash
hf download urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ --cache-dir /models/.hf-cache/hub
hf download urakozz/Qwen4-35B-A3B-DFlash2-W4A16-g64-AutoRound --cache-dir /models/.hf-cache/hub
hf download meta-models/Muse-Glimmer-1.5-30B-INT4 --cache-dir /models/.hf-cache/hub   # the Muse row, optional
hf download meta-models/Muse-Glimmer-1.5-30B-INT4-assistant --cache-dir /models/.hf-cache/hub   # its DFlash-2 drafter
docker pull urakozz/intel-arc-inference-server:1.14.1-bmg-g21
```

Then write the runner and install the unit. The runner must `export` literal `ARCIS_CACHE`, `ARCIS_SERVED_NAME`,
`ARCIS_CONTEXT` and `ARCIS_MAX_CONTEXT` — the helper reads those, and `ARCIS_CACHE` has to be a directory that exists,
so a missing download fails before anything touches the GPU:

```bash
#!/usr/bin/env bash
set -euo pipefail
export ARCIS_REPO=urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ
export ARCIS_CACHE=/models/.hf-cache/hub/models--urakozz--Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ
export ARCIS_SERVED_NAME=qwen4-35b-w4a16
export ARCIS_CONTEXT=131072
export ARCIS_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then export ARCIS_CONTEXT="$1"; fi
exec docker run --rm --name "arcis-${ARCIS_SERVED_NAME}" --device /dev/dri \
  --group-add "$(getent group render | cut -d: -f3)" \
  -v /models/.hf-cache:/root/.cache/huggingface -e HF_HUB_OFFLINE=1 \
  -p 8080:8000 "urakozz/intel-arc-inference-server:1.14.1-bmg-g21" \
  "$ARCIS_REPO" --parallel 1 --spec off --max-len "$ARCIS_CONTEXT"
```

The live Qwen4 runner is past this baseline (reworked 2026-12-26, verified by a live switch): `ARCIS_MAX_CONTEXT=262144`,
`--kv-cache int8`, `--spec auto` (attaches the DFlash 2 drafter — the runner ran `--spec off` until then), `--prefill-backend
l0-int8 --prefill-chunk 2048 --prefix-split-last`, `--n-gram-location auto` with `B70_HOST_MARGIN_GB=4`, and
`--ulimit memlock=-1`. On this 30 GiB host `auto` resolves to `ssd` (the engine's plan: host memory does not hold the
20.8 GB table at a 4 GiB margin), so the n-gram rows stay on the drive. The Muse runner got the same treatment:
`--prefill-backend l0-int8 --prefix-split-last`, `ARCIS_MAX_CONTEXT=262144` (verified to load), `--ulimit memlock=-1`.

The loop fix is **a per-request thinking budget, not penalties — measured**: on 2026-12-16 the quality suite showed
`presence_penalty`/`frequency_penalty` 0.3 (the previous attempt) made this checkpoint worse, not better — `debounce`
ran away to 12,362 reasoning tokens with no answer (deterministic at seed 42, twice) and `parse-query` produced code
that did not compile, where both passed at penalties 0 — and live use showed the penalties did not stop the thinking
loops either. The cut that matches the mechanism is `thinking_budget_tokens` per request (honored by `b70-serve` from
1.5.2): reasoning past the cap is closed and the model must answer, so it only binds when thinking runs away.
The Pi setup and the switch send `thinking_budget_tokens: 8192` whenever arcis is served; any agent client should send
it too. The runner stays as shipped: 1.9.1 had no server-side sampling defaults (`--override-generation-config` exists
upstream but no image carried it until 1.14.0 — 1.9.1 exits at startup with `unknown option`, tested 2026-12-16), and a
server-wide `--reasoning-budget N` is deliberately not set because it would silently bound the quality suite's long
reasoning too. The 1.14.0 image carries the flag, so a server-side default could now cover clients that send nothing;
if it is added, it belongs in the runner by hand, deliberately.

What `journalctl -u arcis.service` shows about the loops (read 2026-12-17, nothing run): the engine's loop guard fired
**193 times over December 15–16**, in sessions at `max_len 131072` with `kv cache bf16` and at `max_len 262144` with
`kv cache int8` alike, so **the loops are not a long-context effect on this engine**. It comes in two forms:

```
loop guard: request chatcmpl-10 ended its thinking: a 57-id cycle repeated 3 times at 2295 of its output
loop guard: request chatcmpl-9 stopped a 26-id cycle repeated 3 times at 12362 of its output
```

The first closes the reasoning and the model answers; the second ends the whole request, which is why the December 16
`debounce` row reads `finish: length` at 12,362 generated ids although the run asked for 16,384 — **the guard stopped
it, not the token cap** — and why its `repeatedLines` is `false` (a 26-id cycle is too short for the line detector).
Those requests had prompts of 77–95 ids and reached 5 % of the allocation, so a `length` row in the quality results is
a repetition event worth reading in the journal, not a context problem.

The two knobs the journal puts in front of you, neither measured here yet:

- **Sampling.** Every start prints `sampling defaults: temperature 1.00, top-p 0.95, top-k 20 (generation_config.json;
  a request's own fields win)`. Qwen4's thinking mode is recommended at 0.6, and the withdrawn penalty attempt had
  bundled 0.6 with the penalties, so temperature 1.0 came back with them. Try `bun run switch --preset=qwen4-arcis:temp06`.
- **Reasoning effort.** b70-serve runs Qwen4 at `high` unless a request names a level (upstream refuses `medium` for
  this family, which is why `bun run pi`'s probe lands on `high`). The loops are inside the reasoning, so
  `bun run switch --preset=qwen4-arcis:effort-low` halves the surface; `reasoning_effort` can also be sent per request.

Both are in `model--switch.preset.yml` as `params`, marked untested. The `qwen4-arcis:ctx256k` rung is a separate question: at
262,144 the planner prints `free 0.0` GB and drops the prefill chunk from 4,096 rows to 2,048, so that rung runs a
different memory plan than the measured one even before any sampling change.

Save it as `/models/arcis/run-qwen4-35b-w4a16.sh`, `chmod 755`, then
`bun run install:units -- --apply` for the unit baseline and `bun run install:server -- --apply` for the helper.

Switch to it, and straight back to llama.cpp, with:

```bash
bun run switch --preset=qwen4-arcis:ctx32k        # the diagnostic rung: find out where it loads at all
bun run switch --preset=qwen4-35b                 # back to llama.cpp UD-IQ4_XS
```

It listens on `/v1` like the other language engines and answers `GET /health` with `{"status":"ok","model":…}` once
loaded, where `model` is the **repo id** it was started with — not `ARCIS_SERVED_NAME`. So the readiness check takes the
id from `/health`, confirms `/v1/models` lists it, and prints it as `MODEL_ID`; comparing the runner's served name
instead made a switch wait out the whole timeout on a server that was already serving.
It serves one model per process on port 8080, which means image generation and the other language models are off while
it runs.

Knobs worth trying one at a time, all of them upstream's and none measured here: `--spec auto` (the DFlash 2 drafter
comes from the HF cache, which is why it is downloaded; the runner above turns it **off** so the first load is one
engine instead of two), `--kv-cache int8` (halves the KV, so doubles the context that fits — upstream marks it "still
being measured"), `--prefill-backend l0-int8` (40–47 % faster prompts, and it changes 3 of 585 next tokens in their own
gate), `--max-num-seqs 4` (up to 4 requests share the card's KV pool), `--n-gram-location ssd|ram` (this box's
`/models` is a non-rotational SSD, so `ssd` is allowed; `ram` would pin 20.8 GB of the 30 GB of system RAM), and
`--prefix-split-last`, which upstream says to leave off for benchmarks. `--reasoning-budget N` is the other runaway-
thinking cut: chat requests get at most N reasoning tokens before the server closes the reasoning and makes the model
answer; a request's own `thinking_budget_tokens` (which Pi sends) still wins over it.

Nothing about this engine's Qwen4 row has been measured on this box except the top rung: **131,072 loads on 22.71 GiB beside the
19.5 GB of weights, decode averaged 114.06 tok/s** (three completions after a warm-up, reasoning on, 256-token cap), and
**the version 3 quality suite scores 14 of 17 there — 10/10 basic, 3/5 complex, 1/2 long** — see
[results.md](../results.md#arcis-qwen4-35b-w4a16-at-131k-december-15-2026). The engine exposes no `/tokenize`, so the
long tasks run through the probe-walk measurement path (the version 4 runs filled the allocation at 109,413–114,425
prompt tokens); the 32,768 and 65,536 rungs have no number. If a switch fails, `journalctl -u arcis.service` names what did
not fit.

### 256,144 context on arcis (loaded once, no speed measure)

Upstream's own recipe serves Qwen4-35B-A3B at **262,144 on one 32 GB card** and at **524,288 with `--kv-cache int8`**.
This card has 22.71 GiB and the checkpoint loads 19.5 GB of weights, so the 256k rung only has a chance with the KV
halved; the engine measures what is left at startup and refuses if it does not fit. To enable it, edit
`/models/arcis/run-qwen4-35b-w4a16.sh` by hand:

1. raise `ARCIS_MAX_CONTEXT` from `131072` to `262144` — the helper reads this value and refuses a switch above it;
2. add `--kv-cache int8` to the `docker run` line (upstream marks it "still being measured").

Then `bun run switch --preset=qwen4-arcis:ctx256k`; the runner already passes the context through `--max-len`, and if
the planner refuses, `journalctl -u arcis.service` names what did not fit. The rung loaded on this card once already:
the journal read 2026-12-17 shows `max_len 262144` sessions with `kv cache int8`, and old-suite quality runs happened
at that allocation on 2026-12-16 — the penalty experiment and a 14/17 run at penalties 0, with both long tasks filling
the allocation ([results.md](../results.md#arcis-qwen4-35b-w4a16-at-131k-december-15-2026) records them). No speed
measurement exists for this rung, and the 32,768 and 65,536 rungs still have no number.

### Muse Glimmer 1.5 30B on arcis (measured 2026-12-26)

The same engine serves [Muse Glimmer 1.5 30B](https://huggingface.co/meta-models/Muse-Glimmer-1.5-30B-INT4) from the
official INT4 QAT checkpoint (Apache-2.0), which v1.14.0 was the first release to support. The runner is
`/models/arcis/run-muse-glimmer-30b-int4.sh`; switch to it with `bun run switch --preset=muse-glimmer-arcis`, or pick
it from the coding menu (the menu row uses the same preset). The preset family (`muse-glimmer-arcis`, `:ctx32k`, `:ctx64k`, `:ctx256k`) carries the checkpoint's recommended sampling (`generation_config.json`: temperature 1.0, top_p 0.95,
top_k 64) and the 8,192-token thinking budget on every request; the free-form runner tag
(`bun run switch --service=arcis --model=muse-glimmer-30b-int4 --context=131072`) still works, but then the switch's
generic arcis fallback caps only the budget and leaves sampling to the engine's defaults. Three things differ from the
Qwen4 runner, each for a reason the engine states out loud:

- **No `--kv-cache`.** Muse refuses the flag by name (`src/cli/b70_serve.cc`): the checkpoint's QAT recipe carries the
  4-bit interleaved K/V itself (4-bit global layers, bf16 sliding layers), so there is nothing to halve.
- **Vision on (`--vision on`).** Loads the checkpoint's own 1.57 GiB tower and its VRAM comes out of the
  context — the trade that cost the Xenithium Muse entry its top rungs. Vision is on by default for every model
  (2026-12-29); the Xenithium Muse runner keeps vision off because its 4.45 GiB tower reservation does not fit
  any rung. A plain start without the flag keeps the whole context but refuses image input.
- **`--spec auto`.** The DFlash 2 drafter (`meta-models/Muse-Glimmer-1.5-30B-INT4-assistant`, 1.7 GB) is in the HF
  cache (downloaded 2026-12-26), so the engine attaches it at load and its startup `spec:` line names it; upstream's
  default, K ≤ 15, picked by the engine. Before that the runner passed `--spec off` and Muse decoded at 25.5 tok/s
  (the journal said "speculative decoding off"; xe-serve's Muse, which runs the same drafter, reads 76–86 tok/s).

The runner cap is now **262,144** (`ARCIS_MAX_CONTEXT`, raised 2026-12-26; the 262,144 rung loads on this B60,
verified by a live switch), and the menu offers 32,768, 65,536, 131,072 and 262,144. Two contract differences from Qwen4 on the same engine, both read out of the v1.14.0 source:

- `reasoning_effort` accepts `low | medium | high | xhigh` only (strengths 8/32/256/512, `src/server/chat_muse.cc`);
  `off`/`none` is refused with HTTP 400, so the switch's smoke check sends `low` for this model (`smokeEffort`).
- `thinking_budget_tokens` is honored like for Qwen4 (the request budget wins, `src/server/server.cc`); the presets
  carry it per request, the switch's fallback caps a free-form switch the same way, and `bun run pi` caps it likewise.

Upstream's figures are B70 figures (v1.14.0 release notes: 169 t/s writing code on one card, 218 on two, 251 with 8
requests at once; v1.14.1 — installed here since 2026-12-26 — is the faster Muse release). The first switch and its post-switch smoke check ran on
2026-12-25, before the presets existed, so it carried only the generic
budget fallback. **Speed and quality are untested**: no row in `content/results.md`. After the next switch, measure at
131,072 with `bun run test:speed` and `bun run test:quality` and record the figures in
[profiles/arcis/muse-glimmer-1.5-30b--int4.md](../../profiles/arcis/muse-glimmer-1.5-30b--int4.md).

## inferzero (experimental, installed 2026-12-25)

A fourth Level Zero engine, [rizagp/inferzero](https://github.com/rizagp/inferzero), serving GGUF checkpoints from a
self-contained release tarball (no Docker, no build step). It has MTP speculative decoding built in (the Qwen4
checkpoint ships an MTP block; `/props` reports `drafter:"mtp"`), a web UI the runner turns off (`--no-webui`), and
an OpenAI-compatible `/v1` on port 8080 like every other language engine here. The engine serves one model per
process, and the runner points it at the same split Qwen4-35B-A3B UD-IQ4_XS GGUFs llama.cpp serves, so inferzero
carries only Qwen4 here (the catalog's Qwen3.5-4B download was removed on 2026-12-25).

**Vision is on by default here too**: `mmproj-Qwen4-35B-A3B-UD-IQ4_XS-f16.gguf` (899 MB, downloaded 2026-12-29)
sits in `/models/gguf` beside the split GGUFs and the engine finds it automatically (`--help all`: "an mmproj-*
image projector ... next to it are found"); no runner flag is needed. The mmproj's VRAM comes out of the context,
so the 131,072 rung is the first one to re-measure after a switch.

**Installed but unmeasured**: the 2026-12-25 validation smoke-chatted the catalog's Qwen3.5-4B on a throwaway port
(8091, ~23.4 tok/s); the Qwen4 runner has not been switched to or measured. The runner caps at **131,072**
(`INFERZERO_MAX_CONTEXT`), so the menu offers 32,768, 65,536 and 131,072 and no rung above that. Whether 32 GB of
weights plan onto this 22.71 GiB card is the engine's own question: if a switch fails, `journalctl -u inferzero.service`
names what did not fit, and a smaller `--context` rung is the first lever.

What is on the server:

| Path | What |
|---|---|
| `/models/inferzero/inferzero-2026.12.25.01-c4276a48-linux-x64/` | the release tarball extracted; `bin/serverz` is the engine |
| `/models/inferzero/current` | symlink the runners exec through; `update:engine:inferzero` swaps it atomically |
| `/models/gguf/unsloth__Qwen4-35B-A3B-UD-IQ4_XS-0000{1,2}-of-00002.gguf` | the Qwen4 GGUF the runner points at (split; shared with llama.cpp) |
| `/models/inferzero/run-qwen4-35b.sh` | runner the helper points `inferzero.service` at |
| `/etc/systemd/system/inferzero.service` | unit baseline, installed **disabled**; the helper rewrites its `ExecStart` |

To reinstall on another box: extract a release tarball (`zero-launcher.sh --check` verifies the runtime), then put a
Qwen4 GGUF on disk — the engine takes a path to a `.gguf` directly (`--model FILE`), no catalog download needed.

Then write the runner and install the unit. The runner must carry literal `INFERZERO_MODEL`, `INFERZERO_SERVED_NAME`,
`INFERZERO_CONTEXT` and `INFERZERO_MAX_CONTEXT` — the helper reads those, and `INFERZERO_MODEL` has to be a GGUF
**file** that exists, so a missing checkpoint fails before anything touches the GPU. For a split GGUF, point at the
first part; the loader reads the sibling parts:

```bash
#!/usr/bin/env bash
set -euo pipefail
INFERZERO_MODEL=/models/gguf/unsloth__Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf
INFERZERO_SERVED_NAME=Qwen4-35B-A3B-UD-IQ4_XS
INFERZERO_CONTEXT=131072
INFERZERO_MAX_CONTEXT=131072
if [[ $# -ge 1 ]]; then INFERZERO_CONTEXT="$1"; fi
exec /models/inferzero/current/bin/serverz --model "$INFERZERO_MODEL" --ctx "$INFERZERO_CONTEXT" --port 8080 --host 0.0.0.0 --no-webui --mtp --think-budget 8192
```

Save it as `/models/inferzero/run-qwen4-35b.sh`, `chmod 755`, then `bun run install:units -- --apply` for the unit
baseline and `bun run install:server -- --apply` for the helper.

Its `/health` answers `{"status":"ok",…}` but carries **no `loaded` field**, so the readiness check waits on the
`/v1/models` listing like xenithium and xe-serve do, and prints the served id (`INFERZERO_SERVED_NAME`) as `MODEL_ID`.
It serves one model per process on port 8080, so image generation and the other language models are off while it runs.
Switch to it, and straight back to llama.cpp, with:

```bash
bun run switch --service=inferzero --model=qwen4-35b --context=131072
bun run switch --preset=qwen4-35b                 # back to llama.cpp UD-IQ4_XS
```

## Removed: the experimental arc-llm-lab setup (2026-12-14)

The patched Vulkan engine, `arc-llm-lab.service` and both GGUF files (`unsloth/Qwen3.8-27B-GGUF` UD-Q4_K_M and
`incoai/Qwen3.8-27B-DFlash2-GGUF`) were deleted from the server on 2026-12-14, together with the Dockerfile, the unit
under `server/etc/systemd/system/`, and the helper's `arc-lab` service key. Its measurements stay in
[results.md](../results.md) as history; they cannot be reproduced here any more.

To put it back: rebuild the image from the pinned [arc-llm-lab](https://github.com/edagher92-coder/arc-llm-lab)
patches on llama.cpp b11524 (`-DGGML_VULKAN=ON`, `-DLLAMA_BUILD_NUMBER=11524`), place both GGUFs in `/models/gguf` as
`unsloth__Qwen3.8-27B-UD-Q4_K_M.gguf` and `incoai__Qwen3.8-27B-DFlash2-Q4_K_M.gguf`, reinstall the unit to
`/etc/systemd/system/`, add the service back to the helper's `SERVICES` map, run `sudo systemctl daemon-reload`, and
re-add the menu entry in `scripts/model--switch/model--switch.coding.ts`. None of that is measured on this box any
more, so treat a reinstall as untested. Leftover server state: the Docker image `arc-llm-lab-experiment:local`
(2.3 GB) and `/models/arc-llm-lab-experiment` (708 MB).
