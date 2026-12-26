#!/usr/bin/env bun
import { detectHardware, type Hardware } from "../model--switch/model--switch.hardware";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run install:check    read-only survey of the SSH host for this cookbook
//
// The survey answers "can this server run the cookbook, and what differs from the reference host?" It
// changes nothing: no service is started, stopped or restarted, no file is written, nothing is pulled.
// It reports the hardware (reusing the model switch's detector), the base prerequisites, which cookbook
// components are already on the host, fit notes for hardware that is not the reference 24 GB card, and
// the next command for everything that is missing.
//
// Exit code: 0 when the survey could run and nothing blocks the cookbook (missing components are
// reported as next steps, not failures); 1 when a blocker is found (no GPU, no /dev/dri, no Docker,
// non-Intel GPU) or the host could not be surveyed.

const COOKBOOK_IMAGES: readonly string[] = [
  "ghcr.io/ggml-org/llama.cpp:server-intel",
  "intel/llm-scaler-omni:0.2.0-b2",
  "intel/llm-scaler-omni:0.1.0-b8",
  "urakozz/intel-arc-inference-server:1.9.1",
  "xenithium:beta",
  "openvino/model_server:2026.4.0-gpu",
];

// The mirrored unit baselines (server/etc/systemd/system/) plus the two units the helper manages that
// have no mirror: llama-cpp.service is created from content/setup.md section 2, the OpenVINO unit is archived.
const WATCHED_UNITS: readonly string[] = [
  "llama-cpp.service",
  "strata.service",
  "xenithium.service",
  "xe-serve.service",
  "arcis.service",
  "b-line.service",
  "comfyui.service",
  "comfyui-3d.service",
  "openvino-model-server.service",
];

const WATCHED_DIRS: readonly string[] = [
  "/models/gguf",
  "/models/Strata",
  "/models/Xenithium",
  "/models/xe-serve",
  "/models/arcis",
  "/models/b-line",
  "/models/b-line/source",
  "/models/comfyui/models",
  "/models/comfyui/input",
  "/models/comfyui/output",
  "/models/comfyui/user",
];

const surveyScript = `set -u
kv() { printf '%s=%s\\n' "$1" "$2"; }
if [ -r /etc/os-release ]; then
  # shellcheck disable=SC1091
  . /etc/os-release
  kv os "\${PRETTY_NAME:-unknown}"
else
  kv os unknown
fi
kv kernel "$(uname -r 2>/dev/null)"
kv user "$(id -un 2>/dev/null)"
kv groups "$(id -Gn 2>/dev/null)"
render_gid="$(getent group render 2>/dev/null | cut -d: -f3)"
if [ -z "$render_gid" ] && [ -e /dev/dri/renderD128 ]; then
  render_gid="$(stat -c %g /dev/dri/renderD128 2>/dev/null)"
fi
kv render_gid "$render_gid"
kv dri "$(ls /dev/dri 2>/dev/null | tr '\\n' ' ' | sed 's/ *$//')"
kv ram_total_gb "$(awk '/^MemTotal/ {printf "%.1f", $2/1024/1024}' /proc/meminfo 2>/dev/null)"
kv swap_total_gb "$(awk 'NR>1 {s+=$3} END {printf "%.1f", s/1024/1024}' /proc/swaps 2>/dev/null)"
# Intel means PCI vendor 8086 on a display-class device; the device name alone is not reliable
# (this host's lspci prints "Battlemage G21 [Arc Pro B60]" with no "Intel" in it).
kv intel_gpu no
if command -v lspci >/dev/null 2>&1 && lspci -mm -d 8086: 2>/dev/null | grep -qiE '"(VGA|3D|Display)'; then
  kv intel_gpu yes
fi
if command -v docker >/dev/null 2>&1; then
  kv docker "$(docker version --format '{{.Server.Version}}' 2>/dev/null)"
  docker_root="$(docker info --format '{{.DockerRootDir}}' 2>/dev/null)"
  if [ -n "$docker_root" ]; then
    kv docker_root "$docker_root"
    kv docker_root_free_gb "$(df -BG --output=avail "$docker_root" 2>/dev/null | tail -1 | tr -dc '0-9')"
  fi
else
  kv docker ""
fi
for image in ${COOKBOOK_IMAGES.join(" ")}; do
  if docker image inspect "$image" >/dev/null 2>&1; then kv "image:$image" present; else kv "image:$image" missing; fi
done
if sudo -n true 2>/dev/null; then
  kv sudo_n yes
  kv sudoers "$(sudo -n ls /etc/sudoers.d/ 2>/dev/null | tr '\\n' ' ' | sed 's/ *$//')"
  if sudo -n grep -sq "^$(id -un) " /etc/sudoers.d/* 2>/dev/null; then
    kv sudoers_user yes
  else
    kv sudoers_user no
  fi
else
  kv sudo_n no
  kv sudoers ""
  kv sudoers_user unknown
fi
if [ -x /usr/local/sbin/llama-model-switch ]; then kv helper present; else kv helper missing; fi
for unit in ${WATCHED_UNITS.join(" ")}; do
  if [ -e "/etc/systemd/system/$unit" ]; then kv "unit:$unit" present; else kv "unit:$unit" missing; fi
done
for dir in ${WATCHED_DIRS.join(" ")}; do
  if [ -d "$dir" ]; then kv "dir:$dir" present; else kv "dir:$dir" missing; fi
done
mount_point=/
[ -d /models ] && mount_point=/models
kv models_mount "$mount_point"
kv disk_free_gb "$(df -BG --output=avail "$mount_point" 2>/dev/null | tail -1 | tr -dc '0-9')"
`;

export type Survey = Map<string, string>;

export const parseSurvey = (output: string): Survey => {
  const survey: Survey = new Map();
  for (const line of output.split("\n")) {
    const separator = line.indexOf("=");
    if (separator > 0) survey.set(line.slice(0, separator), line.slice(separator + 1));
  }
  return survey;
};

export type GpuFit = { name: string; vramGb: number; vramSource?: "counter" | "bar" };

// Fit notes for hardware that is not the reference host. The thresholds and footprints come from the
// numbers the cookbook documents (the ~30 GiB Qwen4 GGUF and its mmap profile, the 13-20 GiB
// checkpoints, the ~16 GB n-gram table note), not from measurements on arbitrary hardware, so every
// note is an estimate the user has to measure before trusting.
export const fitNotes = (gpus: readonly GpuFit[], ramGb: number, intel: boolean): string[] => {
  const notes: string[] = [];
  const vram = Math.max(...gpus.map((gpu) => gpu.vramGb));
  if (!intel) {
    notes.push(
      `The engines in this cookbook (llama.cpp SYCL, Strata, Xenithium, xe-serve, arcis, ComfyUI on XPU) run on Intel ` +
        `Arc; the detected GPU${gpus.length > 1 ? "s are" : " is"} ${gpus.map((gpu) => gpu.name).join(", ")}. ` +
        `Expect nothing to load until the engine choice changes.`,
    );
  }
  if (gpus.length > 1) notes.push("Multiple GPUs detected; every service in this cookbook serves from one card on port 8080.");
  if (intel) {
    if (vram >= 20) {
      notes.push(
        `${vram} GB of VRAM is at least the ~23 GB the reference B60 offers; the documented presets, profiles and ` +
          `context rungs apply as written, and a larger card only adds headroom.`,
      );
    } else if (vram >= 12) {
      notes.push(
        `${vram} GB of VRAM is under the reference card: the ~30 GiB Qwen4 GGUF cannot load on it at all, and only the ` +
          `13-20 GiB checkpoints (xe-serve EXL3, Strata packs, arcis W4A16) are borderline. Prefer smaller quantizations ` +
          `and see content/models.md for fit.`,
      );
    } else {
      notes.push(
        `${vram} GB of VRAM: none of the 30B-class models in this cookbook fit the card. Start with the ~5.6 GB ` +
          `Qwen3.5 9B class (content/text_generation/INSTALL.md) and measure before adding weight.`,
      );
    }
  }
  if (ramGb >= 28) {
    notes.push(`${ramGb} GB of system RAM: the expert-in-RAM strategies (qwen4 profile, n-gram tables) have the room the reference host has.`);
  } else if (ramGb >= 16) {
    notes.push(
      `${ramGb} GB of system RAM is tight for the expert-in-RAM strategies: the qwen4 profile keeps Qwen4's experts ` +
        `there, and the xe-serve n-gram table alone wants ~16 GB (an LM4 variant exists for smaller hosts - ` +
        `content/code_generation/INSTALL.md).`,
    );
  } else {
    notes.push(`${ramGb} GB of system RAM: the expert-offload and n-gram strategies do not fit; prefer checkpoints that load entirely onto the card.`);
  }
  if (gpus.some((gpu) => gpu.vramSource === "bar")) {
    notes.push(
      "The VRAM figure comes from the PCI BAR aperture because the driver exposes no VRAM counter; on Arc the aperture is the\n" +
        "    Resizable-BAR window and over-reports physical VRAM (32G on the 24 GB B60). Treat the VRAM figure above as an upper bound.",
    );
  }
  notes.push("These are footprint estimates from the documented models, not measurements on this hardware; run `bun run test:speed` before trusting any of them.");
  return notes;
};

// What stops the cookbook from working at all. Missing components (helper, units, images) are expected
// before the first install and belong in the next steps, not here.
export const blockers = (survey: Survey, hardware: Hardware | null, hardwareError: string | null): string[] => {
  const found: string[] = [];
  if (hardwareError !== null) found.push(`GPU detection failed: ${hardwareError}`);
  if (survey.get("intel_gpu") !== "yes") found.push("No Intel GPU on a display-class device (PCI vendor 8086); every engine here is Intel Arc only.");
  if ((survey.get("dri") ?? "") === "") found.push("No /dev/dri devices; the Intel GPU driver is not usable (content/setup.md section 1).");
  if ((survey.get("docker") ?? "") === "") found.push("Docker is not installed or its daemon is not reachable for this user.");
  return found;
};

export const nextSteps = (survey: Survey): string[] => {
  const steps: string[] = [];
  const host = survey.get("user") ?? "<host>";
  if (survey.get("helper") !== "present") {
    steps.push(
      `install the root helper (then: bun run install:server -- --apply):\n` +
        `    scp server/usr/local/sbin/llama-model-switch ${host}:/tmp/llama-model-switch\n` +
        `    ssh -t ${host} 'sudo install -o root -g root -m 755 /tmp/llama-model-switch /usr/local/sbin/llama-model-switch'`,
    );
  }
  if (survey.get("sudoers_user") === "no") {
    steps.push(
      `allow the helper without a password for the current user:\n` +
        `    ssh -t ${host} 'printf "%s ALL=(root) NOPASSWD: /usr/local/sbin/llama-model-switch\\n" "$USER" | sudo tee /etc/sudoers.d/llama-model-switch >/dev/null && sudo chmod 440 /etc/sudoers.d/llama-model-switch && sudo visudo -cf /etc/sudoers.d/llama-model-switch'`,
    );
  }
  if (survey.get("sudo_n") === "no") {
    steps.push("sudo needs a password for this user: the switch and install commands run `sudo -n`; allow it for the helper, or run installs interactively with `ssh -t`.");
  }
  const missingUnits = WATCHED_UNITS.filter((unit) => survey.get(`unit:${unit}`) === "missing");
  if (missingUnits.includes("llama-cpp.service")) {
    steps.push("create the llama.cpp unit baseline: content/setup.md section 2, then `sudo systemctl daemon-reload`.");
  }
  const mirroredMissing = missingUnits.filter((unit) => unit !== "llama-cpp.service" && unit !== "openvino-model-server.service");
  if (mirroredMissing.length > 0) {
    steps.push(`install the missing unit baselines: bun run install:units -- --apply (adapts the service user and render GID to this host).`);
  }
  // The OpenVINO service is archived: only suggest its image when the unit is actually installed.
  const missingImages = COOKBOOK_IMAGES.filter(
    (image) =>
      survey.get(`image:${image}`) !== "present" &&
      !(image === "openvino/model_server:2026.4.0-gpu" && survey.get("unit:openvino-model-server.service") !== "present"),
  );
  for (const image of missingImages) steps.push(`pull the image (large; keep the shell open or run it in tmux): docker pull ${image}`);
  const missingDirs = WATCHED_DIRS.filter((dir) => survey.get(`dir:${dir}`) === "missing");
  if (missingDirs.length > 0) {
    steps.push(`create the model directories: sudo mkdir -p ${missingDirs.join(" ")} (the ComfyUI ones are chowned to the server user in content/image_generation/INSTALL.md).`);
  }
  if (survey.get("models_mount") === "/") {
    steps.push("there is no /models mount: the cookbook keeps weights, Strata checkouts and the Docker store there (content/setup.md); the survey fell back to the root filesystem.");
  }
  const diskFree = Number(survey.get("disk_free_gb") ?? "");
  if (Number.isFinite(diskFree) && diskFree > 0 && diskFree < 100) {
    steps.push(`only ${diskFree} GB are free: the image pulls alone are ~90 GB and each 30B checkpoint is 15-45 GB; plan the storage before the first download.`);
  }
  if ((survey.get("swap_total_gb") ?? "") === "0" || survey.get("swap_total_gb") === undefined) {
    steps.push("no swap found; content/setup.md section 1 documents the swap layout this cookbook runs with under load.");
  }
  if ((survey.get("render_gid") ?? "") === "") {
    steps.push("no render group found: the ComfyUI units need its GID (--group-add); check the Intel GPU driver install (content/setup.md section 1).");
  }
  return steps;
};

const line = (label: string, value: string): void => {
  console.log(`${label.padEnd(14)} ${value}`);
};

if (import.meta.main)
  await cli(async () => {
  const host = sshHost();
  let hardware: Hardware | null = null;
  let hardwareError: string | null = null;
  try {
    hardware = await detectHardware(host);
  } catch (error) {
    hardwareError = error instanceof Error ? error.message : String(error);
  }
  const survey = parseSurvey(requireSuccess(host, await runScript(host, surveyScript)));

  console.log(`install:check - read-only survey of ${host}; nothing on the server is changed.`);
  console.log("");
  line("server", `${survey.get("os") ?? "unknown"} (kernel ${survey.get("kernel") ?? "?"}), user ${survey.get("user") ?? "?"}, groups: ${survey.get("groups") ?? "?"}`);
  if (hardware !== null) {
    line(
      "hardware",
      `${hardware.gpus.map((gpu) => `${gpu.name} ${gpu.vramGb} GB${gpu.vramSource === "bar" ? " (PCI BAR aperture, upper bound)" : ""}`).join(" + ")} + ${hardware.systemRamGb} GB system RAM, swap ${survey.get("swap_total_gb") ?? "?"} GB`,
    );
  } else {
    line("hardware", `detection failed: ${hardwareError ?? "unknown"}`);
  }
  line("devices", `/dev/dri: ${survey.get("dri") === "" ? "none" : (survey.get("dri") ?? "?")}; render group GID ${survey.get("render_gid") === "" ? "not found" : (survey.get("render_gid") ?? "?")}`);
  const docker = survey.get("docker") ?? "";
  line("docker", docker === "" ? "not installed or daemon not reachable" : `${docker}, store ${survey.get("docker_root") ?? "?"} (${survey.get("docker_root_free_gb") ?? "?"} GB free)`);
  line("storage", `${survey.get("models_mount") === "/models" ? "/models" : "no /models mount, using /"}: ${survey.get("disk_free_gb") ?? "?"} GB free`);
  line("root access", survey.get("sudo_n") === "yes" ? "passwordless sudo works" : "sudo needs a password (the switch and install commands use sudo -n)");
  console.log("");
  line("helper", survey.get("helper") ?? "?");
  line("sudoers", survey.get("sudoers_user") === "yes" ? `grants the current user (${survey.get("sudoers") ?? ""})` : survey.get("sudoers_user") === "no" ? `no rule for the current user (files: ${survey.get("sudoers") === "" ? "unreadable" : survey.get("sudoers")})` : "unknown (sudo needs a password)");
  for (const unit of WATCHED_UNITS) line(`unit`, `${unit.padEnd(28)} ${survey.get(`unit:${unit}`) ?? "?"}`);
  for (const image of COOKBOOK_IMAGES) line("image", `${image.padEnd(44)} ${survey.get(`image:${image}`) === "present" ? "present" : "missing"}`);
  const missingDirs = WATCHED_DIRS.filter((dir) => survey.get(`dir:${dir}`) === "missing");
  line("dirs", missingDirs.length === 0 ? "all model directories present" : `missing: ${missingDirs.join(" ")}`);

  if (hardware !== null) {
    console.log("");
    console.log("fit on this hardware (estimates, not measurements):");
    for (const note of fitNotes(hardware.gpus, hardware.systemRamGb, survey.get("intel_gpu") === "yes")) console.log(`  - ${note}`);
  }

  const found = blockers(survey, hardware, hardwareError);
  const steps = nextSteps(survey);
  console.log("");
  if (found.length > 0) {
    console.log("BLOCKED:");
    for (const blocker of found) console.log(`  - ${blocker}`);
  }
  if (steps.length > 0) {
    console.log("next steps:");
    for (const step of steps) console.log(`  - ${step}`);
  }
  if (found.length === 0 && steps.length === 0) console.log("Nothing missing: the host carries every cookbook component this survey knows about.");
  if (found.length > 0) process.exitCode = 1;
});