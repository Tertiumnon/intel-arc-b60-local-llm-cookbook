# server/ — what actually runs on the GPU server

Every file here is mirrored at its real absolute path: `server/etc/systemd/system/strata.service`
installs to `/etc/systemd/system/strata.service`, `server/usr/local/sbin/llama-model-switch` to
`/usr/local/sbin/llama-model-switch`, and so on. That one-to-one mapping is the point — reading
this folder tells you what a fresh `ai-b60`-style server needs, and `bun run install:server`
reports drift for the files that must stay in sync — the helper and sudoers fragments (add
`-- --apply` to copy changes into place; nothing is ever restarted). Unit baselines are listed but
never compared or applied, since switches rewrite them.

| Path | Installed as | Notes |
|---|---|---|
| `usr/local/sbin/llama-model-switch` | `/usr/local/sbin/llama-model-switch` (0755) | The only root helper. Rewrites units, starts/stops services, enforces the context ladder (32,768/65,536/131,072/262,144). Its `SERVICES` map must list every service; change it here, re-copy with the installer, update `scripts/model--switch/model--switch.helper.test.ts`. |
| `etc/systemd/system/{strata,xenithium,xe-serve,arcis,comfyui,comfyui-3d}.service` | same path (0644) | Baselines installed by hand once. At runtime the helper **rewrites** their `ExecStart` on every switch, so the live file reflects the last switch, not this template. |
| `etc/sudoers.d/ai-llama-model-switch` | same path (0440) | Lets the `ai` user run the helper without a password. |

Not mirrored here, deliberately:

- `llama-cpp.service` and `openvino-model-server.service` — their baselines are Docker units
  created from `content/text_generation/INSTALL.md` / `content/setup.md`; after that only the
  helper rewrites them, so a static copy would just go stale.
- `/etc/sudoers.d/90-ai-passwordless` (full passwordless sudo for `ai`) — machine provisioning,
  too blunt to propagate from a cookbook; create it by hand on a new server if you want it.
- Everything under `/models` (weights, Strata configs and runners, Xenithium and xe-serve runners) — data,
  not configuration; download/install steps live in the `INSTALL.md` docs.

New-server order of operations: install the Docker/base prerequisites per `content/setup.md`,
then helper + units + sudoers from this folder (helper/sudoers via `bun run install:server --
--apply`, unit baselines by hand with `sudo install -o root -g root -m 644`), then
create the llama-cpp/openvino baselines from their INSTALL.md docs.