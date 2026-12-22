#!/usr/bin/env bun
import { requireSuccess, runScript } from "../ssh--run/ssh--run";

export type Gpu = { name: string; vramGb: number; vramSource?: "counter" | "bar" };
export type Hardware = { gpus: Gpu[]; systemRamGb: number };

// The server is the machine that owns the hardware, so detection runs there.
// VRAM comes from the DRM driver's own counter, not from the PCI BAR window: on Arc the BAR is the 32G
// Resizable-BAR aperture, so the BAR size overstates a 24 GB card by 8 GB (the menu said "max for … 32 GB" on a
// 22.71 GiB B60). The BAR size stays as the fallback for cards whose driver exposes no counter.
const detectScript = `python3 - <<'PY'
import json, os, re, subprocess

def run(cmd):
    return subprocess.run(cmd, capture_output=True, text=True, check=True).stdout

gpus = []
for line in run(["lspci", "-mm"]).splitlines():
    parts = re.findall(r'"([^"]*)"', line)
    match = re.match(r"^(\\S+)\\s+\\S", line)
    if match and len(parts) >= 3 and parts[0] in ("vga", "3dcontroller", "display", "VGA compatible controller", "3D controller", "Display controller"):
        gpus.append({"slot": match.group(1), "name": parts[2], "vramGb": 0})
if not gpus:
    raise SystemExit("no GPU found")

sections = {}
current = None
for line in run(["lspci", "-v"]).splitlines():
    match = re.match(r"^([0-9a-f]{2,4}:[0-9a-f]{2}\\.[0-9])", line)
    if match:
        current = match.group(1)
        sections[current] = []
    elif current:
        sections[current].append(line)

mem = [line for line in open("/proc/meminfo") if line.startswith("MemTotal")][0]

vram = {}
for entry in os.listdir("/sys/class/drm"):
    if not entry.startswith("card"):
        continue
    dev = f"/sys/class/drm/{entry}/device"
    try:
        slot = os.path.basename(os.path.realpath(dev))
        with open(f"{dev}/mem_info_vram_total") as fh:
            vram[slot] = int(fh.read().strip())
    except OSError:
        continue

for gpu in gpus:
    total = vram.get(gpu["slot"])
    if total is not None:
        gpu["vramGb"] = round(total / 1024 ** 3, 1)
        gpu["vramSource"] = "counter"
        continue
    sizes = []
    for line in sections.get(gpu["slot"], []):
        match = re.search(r"(?:Region 0: |Memory at )\\S.*size=(\\d+)([KMGT]?)", line)
        if match:
            value = int(match.group(1))
            sizes.append(value / 1024 if match.group(2) in ("K", "M") else value)
    if sizes:
        gpu["vramGb"] = round(max(sizes), 1)
        gpu["vramSource"] = "bar"

print(json.dumps({"gpus": [{"name": g["name"], "vramGb": g["vramGb"], "vramSource": g.get("vramSource")} for g in gpus], "systemRamGb": round(int(re.search(r"(\\d+)", mem).group(1)) / 1024 / 1024, 1)}))
PY
`;

export const detectHardware = async (host: string): Promise<Hardware> => {
  const data = JSON.parse(requireSuccess(host, await runScript(host, detectScript))) as Hardware;
  if (!Array.isArray(data.gpus) || !data.gpus.length || !data.gpus.every((gpu) => gpu.name && gpu.vramGb > 0) || !Number.isFinite(data.systemRamGb)) {
    throw new Error(`Hardware detection returned an unexpected result: ${JSON.stringify(data)}`);
  }
  return data;
};

export const describeHardware = (hardware: Hardware): string =>
  `${hardware.gpus.map((gpu) => `${gpu.name} ${gpu.vramGb} GB`).join(" + ")} + ${hardware.systemRamGb} GB system RAM`;
