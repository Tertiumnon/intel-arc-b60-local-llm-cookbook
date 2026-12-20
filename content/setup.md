# Server setup and daily use

The Ubuntu 26.04 host runs one model service at a time on port `8080`:

| Service | API path | Status |
|---|---|---|
| llama.cpp (Intel SYCL) | `/v1` | Main service |
| Strata | `/v1` | Experimental |
| Xenithium | `/v1` | Experimental, not installed yet |
| xe-serve (Level Zero) | `/v1` | Installed 2026-12-14, measured 2026-12-15 at 65,536 and 131,072. Muse Glimmer 1.5 30B is wired (2026-12-20) but needs the engine at 0.17.0+ and is unmeasured — [install](./code_generation/INSTALL.md#muse-glimmer-15-30b-on-xe-serve) |
| Intel Arc inference server (Level Zero) | `/v1` | Installed 2026-12-15, experimental B60 support, unmeasured |
| OpenVINO (OVMS) | `/v3` | Archived, disabled |
| ComfyUI (Intel XPU) | ComfyUI API | Image generation, see [image_generation](./image_generation/INSTALL.md) |

Models are in [models.md](./models.md). Measurements are in [results.md](./results.md).
Which engine version each service runs, and what is newest upstream, is a read-only `bun run versions`.
VS Code and other clients are in [clients.md](./clients.md).

## 1. Host checks

```bash
cat /etc/os-release | head -2
ls -l /dev/dri
getent group render        # GID used in the unit below (109 on this host)
sudo docker version
df -h /models
```

The B60 needs a recent kernel and the Intel GPU driver. Enable Resizable BAR
and Above 4G Decoding in the BIOS. Intel's install path is at
[dgpu-docs.intel.com](https://dgpu-docs.intel.com/installation-guides/index.html).

**Swap** (39 GiB, set up 2026-12-14). This host has 30 GiB of RAM and keeps most experts in it, so it swaps under
load: an 8 GiB `/swap.img` on the root filesystem plus a 32 GiB logical volume `ubuntu-vg/swap`, both on the NVMe and
both at the default priority -1. The volume is in `/etc/fstab` by UUID (previous file: `/etc/fstab.bak-20261214-swap`),
and systemd generates its `.swap` unit from that line. It is machine provisioning, like the sudoers fragments, so it is
not mirrored under `server/`. Recreate it with
`sudo lvcreate -n swap -L 32G ubuntu-vg && sudo mkswap /dev/mapper/ubuntu--vg-swap && sudo swapon /dev/mapper/ubuntu--vg-swap`,
then add its UUID to `/etc/fstab`.

`/etc/sysctl.d/99-ai-inference.conf` pairs with it; none of these values is measured, each only states which side of a
trade-off it picks:

| Setting | Value | Why |
|---|---|---|
| `vm.swappiness` | 10 (was 60) | Drop file cache before anonymous pages. The serving process is latency-critical; the model shards are file-backed and re-readable from NVMe. |
| `vm.page-cluster` | 0 (was 3) | No 32 KiB readahead on swap-in; a swapped page is touched by one kernel. |
| `vm.min_free_kbytes` | 1048576 (was 67584) | Strata's expert-cache fill and xe-serve's cold-expert pinning are multi-GB allocations that should not land in direct reclaim. |
| `vm.watermark_scale_factor` | 100 (was 10) | kswapd starts at 1% of memory instead of 0.1%, so those bursts are reclaimed in the background. |
| `vm.dirty_background_bytes` / `vm.dirty_bytes` | 256 MiB / 1 GiB | The ratio defaults allow 3/6 GiB dirty on this box; a 15 GiB checkpoint download plus swap writeback in the same window stalls every writer. |

Deliberately not done: **zram** (its pool would come out of the RAM the engines pin for cold experts, and quantised
weights do not compress), and `swapoff /swap.img` to pull the ~5.4 GiB of `llama-server` anonymous memory back into RAM.
That migration would fit (18 GiB available) but leaves the engines ~6 GiB less free RAM for expert mirrors, which is the
worse trade while you are switching engines by hand. Do it at a quiet moment if decode latency matters more than free RAM:
`sudo swapoff /swap.img && sudo swapon /swap.img`.

Check GPU visibility inside Docker:

```bash
sudo docker run --rm --device /dev/dri \
  --group-add "$(getent group render | cut -d: -f3)" \
  ghcr.io/ggml-org/llama.cpp:server-intel --list-devices
```

This host shows `Intel(R) Arc(TM) Pro B60 Graphics`, 24,480 MiB.

## 2. llama.cpp service (SYCL)

Create `/etc/systemd/system/llama-cpp.service` (new host only; on this host
the switch command rewrites it):

```ini
[Unit]
Description=llama.cpp SYCL server (Arc B60)
After=docker.service network-online.target
Requires=docker.service

[Service]
Restart=on-failure
RestartSec=10
TimeoutStartSec=0
ExecStartPre=-/usr/bin/docker rm -f llama-cpp
ExecStart=/usr/bin/docker run --rm --name llama-cpp \
  --device /dev/dri --group-add=109 \
  --health-cmd="curl -fsS http://localhost:8000/health" --health-start-period=90s \
  -p 8080:8000 -v /models/gguf:/models:ro \
  ghcr.io/ggml-org/llama.cpp:server-intel \
  -m /models/MODEL.gguf --host 0.0.0.0 --port 8000 \
  --n-gpu-layers 999 --ctx-size CONTEXT_TOKENS \
  --cache-type-k q8_0 --cache-type-v q8_0 \
  --parallel 1 --batch-size 512 --ubatch-size 128 --jinja
ExecStop=/usr/bin/docker stop llama-cpp

[Install]
WantedBy=multi-user.target
```

Then `sudo systemctl daemon-reload && sudo systemctl enable --now llama-cpp.service`.
After pulling a new image, restart the service; a running container keeps the old image.

`bun run update:engine:llama` re-tags the image that is on the server as `ghcr.io/ggml-org/llama.cpp:previous-server-intel`,
pulls `:server-intel` and leaves the running container alone; the next switch uses the new build.
`bun run rollback:engine:llama` puts the previous tag back. Only one generation of "previous" is kept.
Both ran on this host on 2026-12-14: `update:engine:llama` moved the unit to the build tagged 2026-12-14 and left the old
image as `:previous-server-intel`, and every measurement in the [December 14 section](./results.md#qwen4-vs-terse-coder-at-131k-december-14-2026)
was taken on that new build. `rollback:engine:llama` has not been exercised.

### SYCL switches (`tune:*`)

`bun run tune:list` shows every Intel SYCL switch this cookbook can set, what `llama-cpp.service` passes right now and
the value upstream uses when nothing is set. One command per switch, one to clear them all:

```bash
bun run tune:sparsefa          # GGML_SYCL_SPARSE_FA=1        (upstream default 0)
bun run tune:mmid              # GGML_SYCL_MMID_SCHED=3       (upstream default 1)
bun run tune:gather            # GGML_SYCL_XMX_GATHER_TYPES=0 (upstream sets every bit)
bun run tune:esimd             # GGML_SYCL_ENABLE_XMX_ESIMD=0 (upstream default 1)
bun run tune:graph             # GGML_SYCL_ENABLE_GRAPH=1     (experimental upstream)
bun run tune:set -- sparsefa=1 # any knob, a value the helper allows
bun run tune:unset -- sparsefa # back to the default for that one
bun run tune:reset             # remove all of them
```

The switches become `-e NAME=VALUE` on the Docker command in the unit, written only by the root helper, so a
non-root config cannot widen the list. Nothing is restarted here: pick the model again with `bun run switch:coding`
and it comes up with the switches still in place, because a model switch does not strip them. **None of them has been
measured on this B60** - defaults are quoted from llama.cpp v1.1.1 `docs/backend/SYCL.md`, read 2026-12-14, and every
one is still a hypothesis to measure at 131,072 context, not a setting to keep.

GGUF files live in `/models/gguf` on the host and are mounted read-only at `/models`.

## 3. Switch models

Run from the repository root on your computer. One-time SSH and helper setup is
in [scripts/README.md](../scripts/README.md#switch-setup-once).

```bash
bun run switch:list               # all llama presets, tested or not
bun run switch --preset=terse              # run a preset
bun run switch --service=strata --model=coder:IQ1_M             # switch to Strata
```

The switch stops the other services, starts the chosen one, waits for the model,
checks health and one reply, and updates `.env` and the VS Code provider.
If the new model fails to load, the previous unit is restored.

Presets are in [scripts/model--switch/model--switch.preset.yml](../scripts/model--switch/model--switch.preset.yml). `bun run switch:coding`
offers the same choices as an interactive menu: engine, then model, then context. The Strata list only offers a
context that has both a config and a runner installed on the host (`/models/Strata/strata-*.json` and `run-*.sh`).

### Qwen4-35B-A3B on llama.cpp (measured at 131K on 2026-12-14)

The GGUF ships its parameter-learning/engram table as a second shard and keeps most experts in system RAM, so on a
24 GB card a plain `llama-server` line is not enough. Two presets groups carry a helper **profile** that adds the
flags; nothing else about the unit changes.

The unprefixed preset is the 128K one, because that is the size real work runs at; `:ctx32k`, `:ctx64k` and
`:ctx256k` are variants for the other rungs of the ladder.

```bash
bun run switch --preset=qwen4-35b            # MTP off, profile qwen4      (128K, the recommended pick)
bun run switch --preset=qwen4-35b:ctx32k     # MTP off, profile qwen4       (32K, to find a load limit)
bun run switch --preset=qwen4-35b-mtp        # MTP draft head on           (128K)
bun run switch --preset=qwen4-35b-moe        # profile qwen4-moe-cache     (128K)
bun run switch --service=llama --model=unsloth/Qwen4-35B-A3B-GGUF/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf \
  --context=65536 --profile=qwen4-moe-cache  # any preset plus any other profile by hand
```

`bun run switch:coding` lists the same models (MTP off, MTP on, and the MoE-cache variant) under **llama.cpp**. Each
entry carries its measured remark from the preset's `note` field - `63.0 tok/s and 9/10 basic tasks - the default coding
pick`, `+4% decode ...`, `+2% decode ...` - and before switching it prints the choice plus a warning when that exact rung
has never run here (`bun run switch:list` shows the same column).
`--profile=` wins over the preset's own profile, so `--preset=qwen4-35b-mtp --profile=qwen4-moe-cache` tests both at once.

| Profile | Flags added to `ExecStart` | Why |
|---|---|---|
| `qwen4` | `--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU` | map the 30 GiB of weights lazily and keep the engram table out of VRAM (Unsloth's documented recipe for a 24 GB card) |
| `qwen4-moe-cache` | the above plus `--moe-cache-mib 4096` | hold streamed experts in a GPU cache; Unsloth measured roughly 2x decode with it, 4,096 MiB is a first guess and the first thing to tune |

None of these settings has been measured on this B60: treat every number as unknown until
[`content/results.md`](./results.md) carries a row. Measure at 128K — 32K and 64K runs only tell you where the
load stops fitting, which is a diagnostic and not a benchmark. Once it loads, compare MTP off against MTP on,
then try `--profile=qwen4-moe-cache` if there is headroom after the KV cache.

## 4. Check the service

```bash
bun run list                                     # model IDs on the API
ssh your-ssh-alias 'systemctl is-active llama-cpp.service strata.service'
ssh your-ssh-alias 'sudo docker logs llama-cpp --tail 50'
```

Large models can return HTTP 503 while loading. Wait for `/health` to return 200.

## 5. Context and memory

- Keep `--parallel 1`. Stop other GPU workloads when a load fails.
- Lower `--ctx-size` first if a model does not load. Reduce `--batch-size` if
  prompt buffers are the problem.
- Keep the q8_0 KV cache unless a smaller cache is tested.
- Lower `--n-gpu-layers` only as a last resort: CPU offload slows generation sharply.
- Client input and output limits must sit below the loaded context. See
  [clients.md](./clients.md#input-and-output-limits).

## 6. Strata (experimental)

[Strata](https://github.com/Niko1221/Strata) runs Qwen3.8-Flash-Next Coder
IQ1_M, Qwen3.8-Flash-Next IQ2_XS, Inkling-2-Mini SQ-20, Qwen4-35B-A3B
(UD-Q4_K_XL) and the alesha-pro GSQ-RCO IQ3_XXS pack (uncensored, see below)
with an OpenAI-compatible API. Source is in `/models/Strata`, model
data in `/models/Strata-data`. The Coder uses 128K context; the others default
to 64K (Inkling 57K). No images.

- Config: `/models/Strata/strata-coder-iq1_m.json`. Backups are named `*.before-*`.
- Defaults: sampling `temperature` 1.0, `top_p` 0.95, `top_k` 20, `repeat_penalty` 1.05;
  `reasoning_effort` **low**; thinking budget 4,096 tokens; loop recovery on.
- A request's own values override the defaults.
- `bun run switch --service=strata --model=coder:IQ1_M` enables `strata.service` and disables llama.cpp.

Strata's [Intel Arc notes](https://github.com/Niko1221/Strata/blob/main/docs/INTEL_ARC.md)
cover build details.

### Updating Strata with one command

`/models/Strata` is a Git clone, so `bun run update:engine:strata` fetches tags, checks out the release the
signed feed offers and runs `./setup.sh --update`. Before that it saves the current tag, the installed
engine list and every `strata-*.json` / `run-*.sh` into `/models/Strata/.cookbook-rollback/<timestamp>/`;
`bun run rollback:engine:strata` restores exactly that and then switches the engine back with
`strata components rollback`. The engine swap test-starts on port 8080, so `update:engine:strata`
stops every service the root helper manages before it works and starts the ones that were running
again afterwards; `rollback:engine:strata` restarts nothing, and neither command touches
`llama-cpp.service` or the model-switch helper. Check what is stale first with the read-only
`bun run versions`.

### November 28 Strata update on the single B60

The server checkout is now Strata 0.2.23 (`4560d0379`); its SYCL engine
0.1.70 was built with AOT target `bmg-g21`. This server has **one 24 GB B60
and 32 GB system RAM**, not the 32 GB B70 used in many upstream measurements.
Configs and runners from before the update are backed up under
`/models/Strata-backup-20261128T082035Z`.

Upstream moved Python, configs, and runners into `/models/Strata/terminal`,
and SYCL code into `/models/Strata/engine/sycl`. Root config/runner symlinks
preserve the existing service helper. The Docker wrapper at
`/models/Strata-data/runtime/strata-sycl.sh` mounts `/models` at `/work` and
runs the new binary from `/work/Strata/engine/build-sycl-aot/strata`.
Existing expert-profile arguments now point into `terminal/data`.

Inkling SQ-20 is the upstream 24 GB choice (19.4 GB of weights, Apache-2.0).
Its dedicated, signature-checked SYCL engine 0.1.70 is installed separately
from the Qwen engine. Initial installation uses the Intel-aware installer:

```bash
cd /models/Strata
STRATA_CONTROL_INSTALL=1 ./setup.sh --setup --backend sycl --yes \
  --family inkling-2-mini --model SQ-20 --context 57344 --vision no \
  --data-dir /models/Strata-data --host 0.0.0.0 --no-start
```

After installation, link `terminal/strata-inkling-2-mini-sq-20.json` and
`terminal/run-inkling-2-mini-sq-20.sh` into `/models/Strata` for the helper.
Choose it through `bun run switch:coding`, or
`bun run switch --service=strata --model=inkling-2-mini:SQ-20`.
Other context sizes remain untested until recorded in [results](./results.md).

### December 5 Strata update and Qwen4-35B-A3B

The server checkout is now Strata 0.2.28. Qwen4-35B-A3B (Apache-2.0, the first
`qwen4exp` model) runs on the B60 through the prebuilt `strata-q4-lite` 0.1.74
SYCL engine, which `strata launch` downloads from the signed feed into
`~/.local/share/strata/components`. The Strata `.strata` tiers (Compact,
Balanced, Ultra) are not on Intel yet; the Unsloth UD-Q4_K_XL GGUF build is the
Intel route (36.2 GB, two shards).

`setup.sh` refuses Qwen4 on Intel, so install through the Terminal:

1. Download the shards into `/models/Strata-data/models/qwen4-35b-a3b`:
   `hf download unsloth/Qwen4-35B-A3B-GGUF UD-Q4_K_XL/<shard> --cache-dir /models/.hf-cache/hub`
   and link them there (the Intel route never downloads models itself).
2. Prepare the trunk view and the pack (the Terminal's adopt route never runs
   these for Qwen4):
   `python3 terminal/tools/qwen4_split_gguf.py --gguf <shard 1> --out trunk40.gguf`
   and `python3 terminal/tools/iq_pack.py --gguf trunk40.gguf --out
   /models/Strata-data/packs/qwen4-35b-a3b-ud-q4_k_xl --compat-bf16`.
3. `cd /models/Strata && ./terminal/bin/strata launch --family qwen4-35b-a3b
   --model UD-Q4_K_XL --model-path /models/Strata-data/models/qwen4-35b-a3b
   --context 65536 --vision off --data-dir /models/Strata-data --port 8090
   --access lan --no-tui --yes` (use a free port while another service holds
   8080; stop it afterwards with `strata launch --stop`). `--access lan` writes
   `"host": "0.0.0.0"` into the run config the way `setup.sh` does; without it
   the config keeps `serve/server.py`'s `127.0.0.1` default and only the server
   itself can reach the API.
4. Link the generated files into `/models/Strata` under the tag the helper
   accepts (`qwen4-ud-q4_k_xl`, which differs from the generated
   `qwen4-35b-a3b-ud-q4_k_xl`):
   `ln -s terminal/run-qwen4-35b-a3b-ud-q4_k_xl.sh run-qwen4-ud-q4_k_xl.sh`, and
   the same for `strata-*.json`. The helper rejects any other name, so linking
   the generated ones leaves the switch reporting the model as not installed.
   Check the config has `"host": "0.0.0.0"` and that
   `./terminal/bin/strata models inspect qwen4-35b-a3b-ud-q4_k_xl` reports
   present with 0 issues, then switch with
   `bun run switch --service=strata --model=qwen4:UD-Q4_K_XL`. A config without
   the host key makes the switch fail with `ECONNREFUSED` after the model is
   loaded: the helper waits on `127.0.0.1`, the switch checks from the client.

The service runs the prebuilt engine directly (no Docker wrapper); the unit's
`ExecStopPost` container cleanup is a no-op for it. On December 6 the engine
loaded and reached ready on the B60 in 55 s at 65,536 context, with a 19.8 GiB
expert cache and 452 MiB of VRAM free. On December 14 the same model was measured at 131,072 context on Strata v0.2.31:
54.8 tok/s decode, 81 ms TTFT ([results](./results.md#qwen4-vs-terse-coder-at-131k-december-14-2026)); its answers were
not part of that run.

### December 17: the alesha-pro GSQ-RCO IQ3_XXS pack (uncensored)

The [alesha-pro/Strata](https://github.com/alesha-pro/Strata) fork and its
[GSQ-RCO IQ3_XXS pack](https://huggingface.co/alesha-pro/Qwen4-35B-A3B-GSQ-RCO-Uncensored-GGUF)
are aimed at NVIDIA RTX 3090 cards: every fork-specific kernel and the bundled
configs are CUDA-only, and the fork's README never mentions Intel Arc. What runs
on the B60 is the **installed upstream Strata's SYCL engine**, which already knows
everything this pack needs (`--control-vector-scaled`/`--cvec-mode`, `--ple-gguf`,
`--draft dflash2`, native IQ3 packs). So this is a model install on the existing
engine, not a second engine. The pack is **uncensored by default**: the refusal
control vector is on in the config and needs no request fields.

Installed state (2026-12-17), all under the existing Strata checkout:

- Weights and extras: `/models/Strata-data/models/qwen4-gsq-iq3xxs/` — shard 1
  (14.5 GB), the shared n-gram PLE table (`ngram-...-IQ4_NL.gguf`, 10.7 GB,
  RAM-mapped through `--ple-io ram`), the control vector, the DFlash 2 drafter
  pack, the expert profile, `mmproj-F16.gguf` (downloaded, not wired: no CPU
  vision encoder is built here), plus `dl.sh` and `install.sh`.
- Trunk split and native pack: `trunk40.gguf` beside the weights and
  `/models/Strata-data/packs/qwen4-gsq-iq3xxs/` (built with the checkout's own
  `terminal/tools/qwen4_split_gguf.py` and `iq_pack.py --compat-bf16`).
- Config and runner: `/models/Strata/terminal/strata-qwen4-gsq-iq3_xxs.json` and
  `run-qwen4-gsq-iq3_xxs.sh`, symlinked into `/models/Strata` under the helper
  tag `qwen4-gsq-iq3_xxs`. Base context 65,536; the 32,768 and 131,072 variants
  are created by the switch on first use, like every other Strata model.
- The helper's `TAG` allow-list and the switch client carry the new family
  (`qwen4-gsq:IQ3_XXS`); `bun run install:server -- --apply` copies the helper.

**The installed engine is too old — update it before the first switch.** The B60
runs Strata engine component `0.1.74` (repo `aab7ddf53`). Its grouped expert
kernel table covers the pack's gate/up types but **not** its down-expert types
(ggml IQ2_XXS/IQ2_XS/IQ3_XXS/IQ3_S/IQ2_S = 16/17/18/21/22), so `strata generate`
refuses the pack at startup — `layer N's experts are …/…, which this engine has
no GPU kernels for` (exit 1) — before allocating anything. The down-expert codecs
landed 2026-12-07 in `708f480a1` (`v0.2.30`+); the signed feed's current engine,
component **`0.1.83`** (repo `158d71b461b2` = Release `0.2.33`), has every type
the pack uses **and** the Qwen4 DFlash 2 geometry loader, so the pack and its
DFlash 2 drafter both run on `0.1.83`. Update with `bun run update:engine:strata` from this repo —
it stops the serving services (the update test-starts the new engine and needs port 8080
free), saves a rollback state, swaps the engine, and starts the services again;
`strata update --check` shows `0.1.74 -> 0.1.83` for `q4_lite`. Until then the
switch client's engine-floor preflight refuses the pack with that update command instead of
starting a unit the engine cannot load. The config and runner already carry host
paths (`/models/Strata-data/...`, `exe: component:strata-q4-lite`,
`cwd: /models/Strata/terminal`), so the start is clean once the engine is new.

To reinstall on a fresh server, run `dl.sh` then `install.sh` in the weights
directory. Nothing is started by either. Switch by hand with
`bun run switch --preset=qwen4-gsq-strata` (131,072), `:ctx64k`, `:ctx32k`, or
`bun run switch --service=strata --model=qwen4-gsq:IQ3_XXS --context=65536`.
**Nothing has been measured on this card yet** — not load, not speed, not
quality; the fork's tok/s figures are RTX 3090 numbers and do not transfer.

## 7. OpenVINO (archived)

`openvino-model-server.service` and its model files are kept but disabled.
Its unit uses `openvino/model_server:2026.4.0-gpu` and `/v3`. Expected state:

```bash
systemctl is-enabled openvino-model-server.service   # disabled
systemctl is-active openvino-model-server.service    # inactive
```

Switch to it only for comparison: `bun run switch --service=openvino --model=OpenVINO/Qwen3-Coder-30B-A3B-Instruct-int4-ov`.

## 8. Xenithium (experimental)

[Xenithium](https://github.com/Niluthon/Xenithium) is a native C++20/SYCL engine for Arc Pro Battlemage with an
OpenAI-compatible `/v1` API. The switch supports it (`--service=xenithium`), but **no model has been measured on
this B60**, so it stays out of [results](./results.md) and its presets stay `untested`. Do not switch to it while
another session is using the GPU: switching stops whichever service holds port 8080.

`bun run switch:coding` offers Xenithium 32k, 64k and 128k, stopping where the installed runner stops:
`XEN_MAX_CONTEXT` is 131,072 here and its plan fits with 1.8 GiB spare (table below). The choice reaches the
runner as an explicit `--context` argument. **131,072 is the recommended pick**, because every real task here is
large; smaller rungs exist for finding a load limit, not for benchmarking. The runner's own default of 49,152 left
the ladder, and 49,152 was the only size ever measured to load and serve on this B60, so every selectable size
now needs a re-measurement.

### Install (once, on an idle server)

Upstream v0.1.0 is days old; pin the tag and note it here.

```bash
ssh your-ssh-alias 'sudo mkdir -p /models/Xenithium /models/xenithium && sudo chown $USER /models/Xenithium /models/xenithium'
ssh your-ssh-alias 'git clone https://github.com/Niluthon/Xenithium.git /models/Xenithium/source'
ssh your-ssh-alias 'git -C /models/Xenithium/source checkout --detach v0.1.0'   # b088533, 38 MB
```

The checkout has no weights and the engine has no release binaries ("the tag's message is the release, nothing is
built"). Install `huggingface_hub` for the `hf` command (`pipx install huggingface_hub`) if you can: without it,
`download-model.sh` falls back to `git clone`, which needs about twice the checkpoint size on disk while
`.git/lfs` holds the LFS objects.

To move to a newer release later, `bun run update:engine:xenithium [-- --tag=vX.Y.Z]` checks out the tag; the image
still has to be rebuilt by hand.

Build in Docker (`XEN_BUILD_REV=$(git -C /models/Xenithium/source describe --always) scripts/docker.sh build`).
The host route (`scripts/install-deps.sh` + `build-host.sh`) also exists, but `install-deps.sh` pins apt packages and
writes `/etc/apt/preferences.d/xenithium-deps.pref`, which changes the driver stack the llama.cpp container rides.

**Throttle the build.** The image compiles with `cmake --build build -j "$(nproc)"` — 32 jobs here, next to a
running Strata that leaves about 6 GB of available RAM. Apply [scripts/xenithium.build-jobs.patch](../scripts/xenithium.build-jobs.patch)
to the checkout and pass the job count; `XEN_BUILD_JOBS=6` took about nine minutes for the whole image (505 objects
plus the host ctest gates) without disturbing anything:

```bash
ssh your-ssh-alias 'git -C /models/Xenithium/source apply /tmp/xenithium.build-jobs.patch'
ssh your-ssh-alias 'cd /models/Xenithium/source && docker build -f docker/Dockerfile \
  --build-arg XEN_BUILD_REV=$(git -C /models/Xenithium/source describe --always) --build-arg XEN_BUILD_JOBS=6 \
  -t xenithium:beta .'    # 4.13 GB image; re-apply the patch after pulling a new tag
```

Measured Hugging Face sizes (2026-12-09), because upstream's stated VRAM footprints are per card at TP2 and do not
match these folders on a single B60:

| Checkpoint | Folder size | Licence |
|---|---:|---|
| [dbirks/Qwen3.8-27B-W4A16-AutoRound](https://huggingface.co/dbirks/Qwen3.8-27B-W4A16-AutoRound) | 18.1 GiB | Apache-2.0 |
| [incoai/Qwen3.8-27B-DFlash2](https://huggingface.co/incoai/Qwen3.8-27B-DFlash2) (drafter) | 3.6 GiB | Apache-2.0 |
| [RecursiveSI/flint-int4](https://huggingface.co/RecursiveSI/flint-int4) | 21.0 GiB | Apache-2.0 |
| [Nanbeige/Nanbeige4.3-33B-INT4](https://huggingface.co/Nanbeige/Nanbeige4.3-33B-INT4) | 21.0 GiB | Apache-2.0 |
| [Intel/Qwen3.8-Flash-Next-W4A16-AutoRound](https://huggingface.co/Intel/Qwen3.8-Flash-Next-W4A16-AutoRound) | 168.8 GiB | other |

The 18 GiB folder is not what lands on the card: the engine's own plan puts the weights at **12.9 GiB**, so the 27B
fits with room to spare (table below). Start with the drafter off (`XEN_DRAFTER=0`, which takes `0`/`1`, not
`on`/`off` as `docs/server-env.md` words it) and add `incoai/Qwen3.8-27B-DFlash2` only if a load leaves room.
Download with
upstream `scripts/download-model.sh <repo> <local-name>` and `MODELS_DIR=/models/xenithium`:

```bash
ssh your-ssh-alias 'cd /models/Xenithium/source && MODELS_DIR=/models/xenithium scripts/download-model.sh dbirks/Qwen3.8-27B-W4A16-AutoRound qwen38-27b-w4a16'
```

That checkpoint lands as `/models/xenithium/qwen38-27b-w4a16`: 7 weight shards plus
`model_extra_tensors.safetensors`, the index, `config.json`, `tokenizer.json`, `generation_config.json` and
`quantization_config.json` — 18.14 GiB (19,473,014,986 bytes) measured on this server, 19 GB of it while the LFS
objects are still in `.git`. The download took about 45 minutes at ~9 MiB/s.

### Runner per model

The unit runs one runner script per model; the switch rewrites its `ExecStart` and reads the settings from the
`export` lines below. `start-server.sh` needs `build/xenithium-server` next to it, which the image build does not
produce, so the runner hands the same variables to the image (`-e NAME` forwards each export) on the host network,
where port 8080 needs no mapping:

```bash
#!/usr/bin/env bash
# The switch rewrites the unit to "run-<tag>.sh CONTEXT" and reads these settings, so XEN_CONTEXT stays a literal.
set -euo pipefail
export XEN_MODEL=/models/xenithium/qwen38-27b-w4a16
export XEN_SERVED_NAME=qwen38-27b-w4a16
export XEN_DRAFTER=0            # 0 or 1
export XEN_HOST=0.0.0.0
export XEN_PORT=8080
export XEN_TP=1                 # one 24 GB B60
export XEN_SLOTS=1              # keep llama.cpp's --parallel 1 rule until concurrency is measured
export XEN_KV=int8
export XEN_CONTEXT=49152        # default; the only size measured to load and serve here
export XEN_MAX_CONTEXT=131072   # largest allocation this card was planned for; larger requests are refused
if [[ $# -ge 1 ]]; then
  [[ "$1" =~ ^[1-9][0-9]*$ ]] || { echo "usage: ${0##*/} [CONTEXT]" >&2; exit 2; }
  export XEN_CONTEXT="$1"
fi
exec docker run --rm --name "xenithium-${XEN_SERVED_NAME}" --network host --device /dev/dri   -v /models:/models:ro   -e XEN_MODEL -e XEN_SERVED_NAME -e XEN_DRAFTER -e XEN_HOST -e XEN_PORT -e XEN_TP -e XEN_SLOTS -e XEN_CONTEXT -e XEN_KV   xenithium:beta scripts/start-server.sh
```

Save it as `/models/Xenithium/run-qwen38-27b-w4a16.sh`, owned by `ai`, then `chmod 755`. The setting names are from
upstream `docs/server-env.md`; check them again after an update.

### The memory plan (measured, no model load)

`SERVE_PLAN=idle` makes `start-server.sh` print its plan instead of loading anything, so it runs beside a live
server; it exits 2 when the load does not fit:

```bash
ssh your-ssh-alias 'docker run --rm --network host --device /dev/dri -v /models:/models:ro \
  -e SERVE_PLAN=idle -e XEN_MODEL=/models/xenithium/qwen38-27b-w4a16 -e XEN_DRAFTER=0 \
  -e XEN_TP=1 -e XEN_SLOTS=1 -e XEN_CONTEXT=49152 -e XEN_KV=int8 xenithium:beta scripts/start-server.sh'
```

Planned for Qwen3.8-27B W4A16, int8 KV, one slot, drafter off, on this B60 (weights 12.92 GiB, scratch 2.24,
embeddings 2.37, state 0.18, reserve 0.25 — all fixed, so only KV grows):

| `XEN_CONTEXT` | KV cache | Planned card total | Of 23.85 GiB free |
|---:|---:|---:|---|
| 49,152 | 1.52 GiB | 19.48 GiB | fits with 4.4 GiB spare |
| 65,536 | 2.03 GiB | 19.99 GiB | fits with 3.9 GiB spare |
| 131,072 | 4.06 GiB | 22.02 GiB | fits with 1.8 GiB spare |

The only finding at every size is `memory.prefix-cut`: the plan wants an 8 GiB host prefix cache and cuts it to
whatever host RAM is left after pinning 9.2 GiB of weights — on a busy box that drops to ~6.8 GiB.

### What a real start looks like (measured, beside a live Strata)

The 49,152-token runner was started twice through `bun run switch --service=xenithium`, and both times it reached
`serving on http://0.0.0.0:8080`:

| Step | Time / size |
|---|---|
| Model load (TP1, W4 a8, int8-fast attention) | 44.5 s |
| Warm-up | 6.8 s |
| VRAM free after the load and KV pool | 7.35 GiB of 22.7 GiB |
| KV pool | 49,152 tokens, 1.52 GiB, 0.25 GiB reserve |
| Prefix cache | 55 snapshots × 146.8 MiB in 7.89 GiB of pinned host memory |

Two things that look like errors in the journal and are not:

- `start-server: cannot see other containers (docker ps: failed to connect to the docker API …)` — the runtime image
  ships the Docker CLI but deliberately gets no socket, so the "is another container holding the cards" check is
  skipped. Do not mount `/var/run/docker.sock` into the serving container to silence it; upstream never gives the
  server one, and systemd plus the switch already own one service at a time.
- The switch waits on `/v1/models` naming the model, because `/health` answers a bare 200 with an empty body
  (`src/server/server.cpp`, the `/health` branch). A readiness check that parses that body never succeeds.

### Unit and helper

```bash
scp server/etc/systemd/system/xenithium.service your-ssh-alias:/tmp/
ssh -t your-ssh-alias 'sudo install -m 644 /tmp/xenithium.service /etc/systemd/system/xenithium.service && sudo systemctl daemon-reload'
scp server/usr/local/sbin/llama-model-switch your-ssh-alias:/tmp/llama-model-switch
ssh -t your-ssh-alias 'sudo install -o root -g root -m 755 /tmp/llama-model-switch /usr/local/sbin/llama-model-switch'
ssh your-ssh-alias 'systemctl is-enabled xenithium.service || true'   # disabled until you switch to it
```

Do not `systemctl enable --now` it while another service is serving.

### Switch

```bash
bun run switch --service=xenithium --model=qwen38-27b-w4a16 --context=65536
ssh your-ssh-alias 'ls /models/Xenithium/run-*.sh'    # installed runner tags
```

Always pass `--context`: the only installed runner defaults to `XEN_CONTEXT=49152`, which is no longer on the served
ladder (32K/64K/128K/256K), and the helper now refuses an off-ladder size for llama.cpp, Strata ctx tags and
Xenithium alike. The switch also refuses a context the installed runner does not serve, so change `XEN_CONTEXT` in the
runner and give it a matching tag rather than passing a larger `--context`. **Only ~49K has ever been measured here**;
expect 262,144 to fail on one 24 GB card until something says otherwise. Return to the main service with
`bun run switch --preset=terse`.

The menu lists Xenithium before anything is installed on the server, so expect these errors and finish the steps
above: `service must be llama, strata, ...` means `/usr/local/sbin/llama-model-switch` is still an older
copy; `.../xenithium.service is missing` or `has no runner ExecStart` means the unit was never installed; and
`run-<tag>.sh is missing` means the runner or checkpoint is not in place.

## Troubleshooting

- **No SYCL device:** check `/dev/dri`, the render GID, and `--device`/`--group-add` in the unit.
- **Service does not start:** `sudo journalctl -u llama-cpp.service -n 100 --no-pager`.
- **Port 8080 busy:** stop the other container or service first.
- **Model missing in client:** use the exact ID from `/v1/models`.
