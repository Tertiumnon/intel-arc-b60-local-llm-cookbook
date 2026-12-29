# Server setup and daily use

The Ubuntu 26.04 host runs one model service at a time on port `8080`:

| Service | API path | Status |
|---|---|---|
| llama.cpp (Intel SYCL) | `/v1` | Main service |
| Strata | `/v1` | Experimental |
| Xenithium | `/v1` | Installed 2026-12-22 (v0.3.1, then the PR #96 Muse branch), measured 2026-12-22 at 131,072. Qwen4-35B-A3B int4 and Muse Glimmer 1.5 30B are installed and measured at 131,072 (9/9 quality each); 262,144 is a plan only — [results](./results.md#xenithium-qwen4-35b-a3b-int4-at-131k-december-22-2026), [§8](#8-xenithium-experimental) |
| xe-serve (Level Zero) | `/v1` | Installed 2026-12-14, measured 2026-12-15 at 65,536 and 131,072. Muse Glimmer 1.5 30B is installed (2026-12-20), unmeasured, and needs the engine at 0.17.0+ — [install](./code_generation/INSTALL.md#muse-glimmer-15-30b-on-xe-serve) |
| Intel Arc inference server (Level Zero) | `/v1` | Image `1.14.1-bmg-g21` since 2026-12-26 (B60 `CardSupport::Full` since 1.14.0); Qwen4 measured at 131,072 (re-measured 2026-12-26 with the DFlash drafter + l0-int8 prefill), Muse Glimmer 1.5 30B measured 2026-12-26 at 131,072 and loads at 262,144 — [results](./results.md#arcis-qwen4-35b-w4a16-at-131k-december-15-2026); runners follow upstream's B60 recipe (DFlash, l0-int8, chunk 2048, prefix-split-last) — [install](./code_generation/INSTALL.md#intel-arc-inference-server-arcis-experimental-on-this-card) |
| inferzero (Level Zero) | `/v1` | Installed 2026-12-25, unmeasured; serves Qwen4-35B-A3B UD-IQ4_XS, runner caps at 131,072 — [install](./code_generation/INSTALL.md#inferzero-experimental-installed-2026-12-25) |
| OpenVINO (OVMS) | `/v3` | Archived, disabled |
| ComfyUI (Intel XPU) | ComfyUI API | Image generation, see [image_generation](./image_generation/INSTALL.md) |

Models are in [models.md](./models.md). Measurements are in [results.md](./results.md).
Which engine version each service runs, and what is newest upstream, is a read-only `bun run versions`.
VS Code and other clients are in [clients.md](./clients.md).

## 1. Host checks

On a server you have not prepared yet, run the automated survey first: `bun run install:check` (read-only)
reports the same facts below plus which cookbook components are already installed, and prints fit notes and
the next command for hardware that differs from this host. The manual checks are:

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
bun run switch --service=strata --model=qwen4:UD-Q4_K_XL       # switch to Strata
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

[Strata](https://github.com/Niko1221/Strata) runs Inkling-2-Mini SQ-20,
Qwen4-35B-A3B (UD-Q4_K_XL) and the alesha-pro GSQ-RCO IQ3_XXS pack (uncensored, see
below) with an OpenAI-compatible API. Source is in `/models/Strata`, model
data in `/models/Strata-data`. The Qwen4 pack uses 128K context; the others default
to 64K (Inkling 57K). No images.

- Config: `/models/Strata/strata-<tag>.json`, one per served model. Backups are named `*.before-*`.
- Defaults: sampling `temperature` 1.0, `top_p` 0.95, `top_k` 20, `repeat_penalty` 1.05;
  `reasoning_effort` **low**; thinking budget 4,096 tokens; loop recovery on.
- A request's own values override the defaults.
- `bun run switch --service=strata --model=qwen4:UD-Q4_K_XL` enables `strata.service` and disables llama.cpp.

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
  --family inkling-2-mini --model SQ-20 --context 57344 --vision yes \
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
   --context 65536 --vision on --data-dir /models/Strata-data --port 8090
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

Switch to it only for comparison: `bun run switch --service=openvino --model=OpenVINO/<repo>`; the service carries
no default pack any more (Qwen3-Coder-30B-A3B was removed as deprecated).

## 8. Xenithium (experimental)

[Xenithium](https://github.com/Niluthon/Xenithium) is a native C++20/SYCL engine for Arc Pro Battlemage with an
OpenAI-compatible `/v1` API. The switch supports it (`--service=xenithium`). Qwen4-35B-A3B int4 loaded, served and
answered at 131,072 on 2026-12-22 — [results](./results.md#xenithium-qwen4-35b-a3b-int4-at-131k-december-22-2026) —
so one rung is measured and the rest of the ladder stays untested. Do not switch to it while another session is
using the GPU: switching stops whichever service holds port 8080.

`bun run switch:coding` offers Xenithium 32k, 64k, 128k and 256k, stopping where the installed runner stops:
`XEN_MAX_CONTEXT` is 262,144 here. The choice reaches the runner as an explicit `--context` argument. **131,072 is
the recommended pick** — the measured rung, because every real task here is large; smaller rungs exist for finding
a load limit, not for benchmarking, and 262,144 has never been started on this B60 (the plan below is its only
evidence). The runner's own default is 131,072.

### Install (once, on an idle server)

The installed tag is v0.3.1 (moved from v0.1.0 on 2026-12-22); pin the tag and note it here.

```bash
ssh your-ssh-alias 'sudo mkdir -p /models/Xenithium /models/xenithium && sudo chown $USER /models/Xenithium /models/xenithium'
ssh your-ssh-alias 'git clone https://github.com/Niluthon/Xenithium.git /models/Xenithium/source'
ssh your-ssh-alias 'git -C /models/Xenithium/source checkout --detach v0.3.1'
```

The checkout has no weights and the engine has no release binaries ("the tag's message is the release, nothing is
built"). Install `huggingface_hub` for the `hf` command (`pipx install huggingface_hub`) if you can: without it,
`download-model.sh` falls back to `git clone`, which needs about twice the checkpoint size on disk while
`.git/lfs` holds the LFS objects.

To move to a newer release later, `bun run update:engine:xenithium [-- --tag=vX.Y.Z]` checks out the tag; the image
still has to be rebuilt by hand. `-- --ref=96` (a pull request number) or `-- --ref=<tag|branch|sha>` moves the
checkout to pre-release work the release feed cannot name — the PR head is fetched from the base repository as
`refs/pull/N/head` — and the image rebuild is printed the same way.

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

The installed model is **Qwen4-35B-A3B int4** (upstream `qwen4-35b-a3b`, arch `qwen38`,
`model_type` `qwen4_moe`): on one card the FP8 checkpoint does not fit (30 GiB of experts at TP1, 16.5 GiB per card
at TP2), so the single-card form is the ready-to-run int4 checkpoint with BF16 trunk and int8 n-gram rows.
Apache-2.0, 41.9 GiB on disk (`Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound`); the int4 experts are 15.5 GiB
on the card at TP1. The upstream one-card preset (`models/presets/qwen4-35b-a3b.tp1.env`) drafts with the
checkpoint's own MTP layer (`XEN_MTP=self`), not DFlash 2, and keeps a 1,048,576-token int8-v4 KV pool with 4 slots
of 262,144 — about 2,000 of the 10,240 experts stay in pinned host RAM until the pool fills. The 131,072 rung was
started and measured on 2026-12-22 ([results](./results.md#xenithium-qwen4-35b-a3b-int4-at-131k-december-22-2026));
the 262,144 rung has never been started, and `SERVE_PLAN=idle` below is the fit check before that.

Download with upstream `scripts/download-model.sh` and `MODELS_DIR=/models/xenithium`:

```bash
ssh your-ssh-alias 'cd /models/Xenithium/source && PATH="$HOME/.local/bin:$PATH" MODELS_DIR=/models/xenithium scripts/download-model.sh Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound qwen4-35b-a3b-w4a16'
```

That lands `/models/xenithium/qwen4-35b-a3b-w4a16` (about 42 GiB; the `hf` download took most of an hour at ~1 GiB/min
on 2026-12-22). The `qwen38-27B-W4A16` runner installed on 2026-12-09 is superseded by this one and stays only as a
fallback; do not wire new work to it.

### Runner

The unit runs one runner script per model; the switch rewrites its `ExecStart` and reads the settings from the
`export` lines below. `start-server.sh` layers the shipped preset (`XEN_MODEL_ENV` + `XEN_Q38_TP`) under those
exports, so the exports win: `XEN_MODEL` points at the `/models` copy (the preset's `~/models` default is for the
upstream layout) and `XEN_CONTEXT` stays a literal the helper can parse. `start-server.sh` needs
`build/xenithium-server` next to it, which the image build does not produce, so the runner hands the same variables
to the image (`-e NAME` forwards each export) on the host network, where port 8080 needs no mapping:

```bash
#!/usr/bin/env bash
# Xenithium runner for Wrapzii/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound, served from the xenithium:beta image.
# llama-model-switch rewrites its unit to "run-qwen4-35b-a3b-w4a16.sh CONTEXT" and reads the settings below, so
# the default XEN_CONTEXT stays a literal it can parse. The shipped qwen4-35b-a3b preset layers the one-card
# settings under these exports, which win over the preset.
set -euo pipefail
export XEN_MODEL=/models/xenithium/qwen4-35b-a3b-w4a16
export XEN_SERVED_NAME=qwen4-35b-a3b
export XEN_MODEL_ENV=qwen4-35b-a3b
export XEN_Q38_TP=1
export XEN_VISION=1
export XEN_HOST=0.0.0.0
export XEN_PORT=8080
export XEN_CONTEXT=131072
export XEN_MAX_CONTEXT=262144
if [[ $# -ge 1 ]]; then
  [[ "$1" =~ ^[1-9][0-9]*$ ]] || { echo "usage: ${0##*/} [CONTEXT]" >&2; exit 2; }
  export XEN_CONTEXT="$1"
fi
exec docker run --rm --name "xenithium-${XEN_SERVED_NAME}" --network host --device /dev/dri \
  -v /models:/models:ro \
  -v /models/Xenithium/source/models:/opt/xenithium/models:ro \
  -e XEN_MODEL -e XEN_SERVED_NAME -e XEN_MODEL_ENV -e XEN_Q38_TP -e XEN_VISION -e XEN_HOST -e XEN_PORT -e XEN_CONTEXT \
  xenithium:beta scripts/start-server.sh
```

Save it as `/models/Xenithium/run-qwen4-35b-a3b-w4a16.sh`, owned by `ai`, then `chmod 755`. `XEN_VISION=1` matches
the shipped `.tp1` preset's default: vision is on for every model since 2026-12-29 (about 1.1 GiB of encoder VRAM,
taken from the hot experts per `docs/server-env.md`); the Muse runner keeps `XEN_VISION=0` because its 4.45 GiB
tower reservation leaves room for only 10,432 tokens (see below). The second mount puts the
host checkout's `models/` (shipped presets plus the per-model file) over the image's copy. The setting names are from
upstream `docs/server-env.md` and the preset files; check them again after an update. The helper's ceiling check
reads `XEN_MAX_CONTEXT` from the first mention, so never write `NAME=value` in a comment above its export.

### Per-model settings file

The shipped `qwen4-35b-a3b` preset is keyed to the upstream folder `~/models/Qwen4-35B-A3B-Abliterated-W4A16-AutoRound`,
so pointing `XEN_MODEL` at `/models/xenithium/qwen4-35b-a3b-w4a16` makes the server skip it (and its `.tp1` layer) with
"is for /root/models/..., not XEN_MODEL=...". Keep a per-model file named after the folder, carrying the one-card
settings plus the three overrides:

```bash
ssh your-ssh-alias 'cp /models/Xenithium/source/models/presets/qwen4-35b-a3b.tp1.env /models/Xenithium/source/models/qwen4-35b-a3b-w4a16.env'
# then prepend XEN_MODEL=/models/xenithium/qwen4-35b-a3b-w4a16, XEN_SERVED_NAME=qwen4-35b-a3b,
# XEN_Q38_TP=1, XEN_THINKING=auto
```

It is untracked, so `bun run update:engine:xenithium` leaves it alone; re-copy it after an engine update and re-run the
plan below.

### The memory plan (no model load)

`SERVE_PLAN=idle` makes `start-server.sh` print its plan instead of loading anything, so it runs beside a live
server; it exits 2 when the load does not fit:

```bash
ssh your-ssh-alias 'docker run --rm --network host --device /dev/dri -v /models:/models:ro \
  -v /models/Xenithium/source/models:/opt/xenithium/models:ro \
  -e SERVE_PLAN=idle -e XEN_MODEL=/models/xenithium/qwen4-35b-a3b-w4a16 -e XEN_SERVED_NAME=qwen4-35b-a3b \
  -e XEN_MODEL_ENV=qwen4-35b-a3b -e XEN_Q38_TP=1 -e XEN_HOST=0.0.0.0 -e XEN_PORT=8080 \
  -e XEN_CONTEXT=131072 xenithium:beta scripts/start-server.sh'
```

Planned on this B60 (v0.3.1, one-card preset, 4 slots, int8-v4 KV, 3 GiB reserve; the plan fills the card to
23.849 of 23.85 GiB by design — the auto KV pool takes what the reserve leaves):

| `XEN_CONTEXT` | KV pool | Hot experts on card | Cold experts in host RAM | Pinned host RAM | Findings |
|---:|---:|---:|---:|---:|---|
| 131,072 | 524,288 tokens, 4.68 GiB | 5,830 of 10,240 | 4,410 | 11.61 GiB | none |
| 262,144 | 1,048,576 tokens, 9.37 GiB | 2,533 of 10,240 | 7,707 | 16.59 GiB | none |

Both rungs fit on paper, but the top rung keeps only a quarter of the experts on the card, so decode pays PCIe
reads once the pool fills. The 131,072 rung has been started since (2026-12-22,
[results](./results.md#xenithium-qwen4-35b-a3b-int4-at-131k-december-22-2026)); 262,144 has not — a plan is not
a load.

Two things that look like errors in the journal and are not:

- `start-server: cannot see other containers (docker ps: failed to connect to the docker API …)` — the runtime image
  ships the Docker CLI but deliberately gets no socket, so the "is another container holding the cards" check is
  skipped. Do not mount `/var/run/docker.sock` into the serving container to silence it; upstream never gives the
  server one, and systemd plus the switch already own one service at a time.
- The switch waits on `/v1/models` naming the model, because `/health` answers a bare 200 with an empty body
  (`src/server/server.cpp`, the `/health` branch). A readiness check that parses that body never succeeds.

### Muse Glimmer 1.5 30B (port branch, measured 2026-12-22)

On 2026-12-22 the checkout moved from the `v0.3.1` tag to the head of PR #96 (`muse-glimmer-1.5-30b`, `e3045f1`) with
`bun run update:engine:xenithium -- --ref=96`, and the `xenithium:beta` image was rebuilt from it. The move carried
the build-jobs patch (the PR does not touch `docker/Dockerfile` or `models/presets/`). The port adds a `muse_glimmer`
architecture on the qwen35 runtime — 32q/2kv group-16 GQA, sliding-2048 and full-NoPE rings, sandwich RMSNorm,
untied head — plus a 50-block ViT-G/14 vision tower, and it serves GPTQ int4 (group 128, symmetric, `desc_act=false`)
baked from `OpenUncensored/Muse-Glimmer-1.5-30B-Uncensored`. Upstream validated it on 2× B70 (TP2) and one B70; on this B60 it has now been served and measured once, at
131,072 with vision off — 9/9 quality ([results](./results.md#xenithium-muse-glimmer-15-30b-at-131k-december-22-2026)).
The rungs below are that measurement and plans above it.

Checkpoint and drafter, downloaded 2026-12-22 with upstream `scripts/download-model.sh` and
`MODELS_DIR=/models/xenithium`:

```bash
ssh your-ssh-alias 'cd /models/Xenithium/source && PATH="$HOME/.local/bin:$PATH" MODELS_DIR=/models/xenithium scripts/download-model.sh muni501/Muse-Glimmer-1.5-30B-GPTQ-Int4-G128 muse-glimmer-30b-gptq-int4'
ssh your-ssh-alias 'cd /models/Xenithium/source && PATH="$HOME/.local/bin:$PATH" MODELS_DIR=/models/xenithium scripts/download-model.sh meta-models/Muse-Glimmer-1.5-30B-assistant muse-glimmer-30b-assistant'
```

The bake is the PR author's: 20.8 GiB in six shards, with vision, projector, embeddings and `lm_head` left bf16.
The drafter is the official DFlash-2 assistant (5.2 GiB). The serving recipe is `docs/muse-glimmer.md` in the
checkout; the runner `/models/Xenithium/run-muse-glimmer-30b-gptq-int4.sh` carries it adapted to one card and to
this card's memory — `XEN_TP=1` (the recipe's 2 is for two B70s), jinja chat template, **vision off**
(`XEN_VISION=0`; the fit note below explains), 8 slots, `XEN_KV_POOL_TOKENS=auto`, prefix cache, 4096-token
prefill chunks, `XEN_DRAFTER=1` with `XEN_DRAFTER_MODEL` at the assistant directory, `XEN_SEG_ROWS=8`, drafter
tree and draft vocab off, int4 drafter. Default and ceiling are 131,072; the trained length is 1,048,576 but no
rung above this has been started here.

**The first switch on 2026-12-22 (16:35) refused the documented recipe, and the fit gate is the load itself.**
With the recipe's vision on, the load's own KV check reported: 6.97 GiB of VRAM free after the weights (the
drafter is already loaded by then), 1.5 GiB kept for the runtime's first use, 4.45 GiB set aside for the vision
tower loaded after the model — leaving room for at most **10,432 tokens** of context, below the helper's lowest
rung, so no rung was servable and the helper restored the Qwen4 unit. The binding term is the tower reservation,
not the weights: the vision plan zeroes its reservation when `XEN_VISION` is 0, and the 131,072-token KV
(1.79 GiB, of which ~0.95 GiB is fixed ring buffers) then fits the 5.47 GiB with room to spare — on paper, and it
did load on the 16:43 retry with vision off (below). If you want vision back, the honest options are a bigger card or the smaller official
INT4 QAT checkpoint (13.38 GiB LLM + 1.57 GiB vision, which xe-serve serves); the Xenithium port has not been
shown to load that checkpoint. A `SERVE_PLAN=idle` run with the runner's exports is still the cheap way to
confirm a fit before a switch — but its free-VRAM figure is only meaningful with the service stopped, since a
running service holds the card.

**The retry on 2026-12-22 (16:43) loaded — and then died in the response check.** With vision off the model loaded
in 60.5 s (`KV pool ... 131072 tokens ... VRAM free 4.76 after the load`) and served; the switch printed
`MODEL_ID=muse-glimmer`, and then `checkModel` failed with HTTP 200 and empty content. The cause is the smoke
request's shape, not the model: it sends `reasoning_effort: "none"`, which the server turns into a thinking-off
request with the effort dropped — and Muse's Jinja template defaults an absent effort to `xhigh`, a "Reasoning
strength: 512" line in the system prompt. The model thinks in `to=self` blocks, the parser drops them while
thinking is off, and the check's 128-token budget runs out before the answer arrives. The check now sends
`reasoning_effort: "low"` (the template's minimal setting) for the Xenithium Muse entry — `smokeEffort()` in
`scripts/model--switch/model--switch.coding.ts`, with a test pinning the split — and `none` everywhere else. This
has now been re-run on the card: with the fix in place the 131,072 rung loads with vision off, passes the check, and
was measured the same day — 9/9 quality, and a speed run whose decode figure is a tool artifact (see
[results](./results.md#xenithium-muse-glimmer-15-30b-at-131k-december-22-2026)).

**The PR branch fails its own host gates; this box carries a local patch for them.** The settings gate (test 1) failed
the first image build on 2026-12-22 for three things the PR left behind: it read `XEN_PF_PROFILE` and
`XEN_MUSE_ANSWER_FALLBACK` with raw `std::getenv` (the gate allows reads only through `util/env.hpp`), and it added
the `muse_glimmer` arch settings without regenerating `tests/data/settings_catalog.json` and the `docs/server-env.md`
tables. [scripts/xenithium.muse-gate-fixes.patch](../scripts/xenithium.muse-gate-fixes.patch) fixes all three in the
working tree: the two reads go through `env_flag` / `env_unless_zero` (`src/arch/qwen35/model.cpp` already reads
`XEN_PF_PROFILE` through `env_flag`), `XEN_MUSE_ANSWER_FALLBACK` joins the scan's tool-variable whitelist, and the
two generated files are regenerated with `build/xenithium-settings snapshot --write` and `docs --write`. Re-apply it
after any checkout of the PR branch, next to the build-jobs patch:

```bash
ssh your-ssh-alias 'git -C /models/Xenithium/source apply --check /tmp/xenithium.muse-gate-fixes.patch 2>/dev/null && git -C /models/Xenithium/source apply /tmp/xenithium.muse-gate-fixes.patch || echo "gate fixes already in the working tree"'
```

### Switch

```bash
bun run switch --service=xenithium --model=qwen4-35b-a3b-w4a16 --context=131072
bun run switch --service=xenithium --model=muse-glimmer-30b-gptq-int4 --context=131072
ssh your-ssh-alias 'ls /models/Xenithium/run-*.sh'    # installed runner tags
```

Always pass `--context`: the runner defaults to `XEN_CONTEXT=131072`, and the helper refuses an off-ladder size for
llama.cpp, Strata ctx tags and Xenithium alike. The switch also refuses a context above the runner's
`XEN_MAX_CONTEXT` — 262,144 for the Qwen4 runner, 131,072 for the Muse Glimmer runner — so change that in the runner
rather than passing a larger `--context`. 131,072 is
measured for both runners ([results Qwen4](./results.md#xenithium-qwen4-35b-a3b-int4-at-131k-december-22-2026),
[results Muse](./results.md#xenithium-muse-glimmer-15-30b-at-131k-december-22-2026)); before starting 262,144 on
the Qwen4 runner for the first time, confirm the fit with `SERVE_PLAN=idle` — a plan is not a load.
Return to the main service with `bun run switch --preset=terse`.

The menu lists Xenithium before anything is installed on the server, so expect these errors and finish the steps
above: `service must be llama, strata, ...` means `/usr/local/sbin/llama-model-switch` is still an older
copy; `.../xenithium.service is missing` or `has no runner ExecStart` means the unit was never installed; and
`run-<tag>.sh is missing` means the runner or checkpoint is not in place.

## 9. b-line (experimental)

[b-line](https://github.com/nxtlvlyt/b-line) is a fork of Xenithium, built natively (CMake +
`scripts/build-host.sh`) instead of in Docker. The switch supports it (`--service=b-line`, runner tag
`muse-glimmer-w4-g32`), and the coding menu offers it at 32k, 64k and 128k. The engine is installed at
`v1.4.0-rc1` (`/models/b-line/source`, binary `build/xenithium-server`), with the packs under
`/models/b-line/models` (`W4-g32`, `QAT-g256`, `DBlaze-P8`, `Vision-Q8`); the runner serves id `muse`
and caps at 131,072 (`XEN_MAX_CONTEXT`). It loaded and answered at 131,072 on 2026-12-26, but no
`test:speed` / `test:quality` run has been recorded yet — see `profiles/b-line/`.

The fork's Muse template opens a think block that only the closing tag closes, so requests must use
`chat_template_kwargs: { enable_thinking: false }` with no `reasoning_effort` field; the switch's smoke
request and the quality harness already do this. The `b-line.service` unit is hand-installed (disabled)
from `server/etc/systemd/system/b-line.service` and rewritten by the helper on each switch.

Move the engine with `bun run update:engine:b-line [-- --tag=vX.Y.Z] [-- --check]` (rollback:
`bun run rollback:engine:b-line`); the update stops the serving services, saves the live commit and
`build/` directory under `/models/b-line/.cookbook-rollback/`, checks the tag out and rebuilds
`xenithium-server` with `scripts/build-host.sh`. `bun run versions` reports the installed tag against
the newest upstream release. An attempted move to `v1.5.7` failed at the final SYCL link (icpx
`llvm-foreach` segfault, even with the other services stopped and `-j 1`), so `v1.4.0-rc1` stays the
only known-good b-line until that link is fixed upstream.

## Troubleshooting

- **No SYCL device:** check `/dev/dri`, the render GID, and `--device`/`--group-add` in the unit.
- **Service does not start:** `sudo journalctl -u llama-cpp.service -n 100 --no-pager`.
- **Port 8080 busy:** stop the other container or service first.
- **Model missing in client:** use the exact ID from `/v1/models`.
