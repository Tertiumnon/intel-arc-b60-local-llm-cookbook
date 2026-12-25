// Which process the speed test reads memory from, and how it reads it.
//
// The engine on port 8080 is exactly one systemd unit, and that unit is the only reliable way to find the process
// whose memory is worth reporting. The old probe ran `pgrep -x llama-server` on the host, which matches any llama.cpp
// image: on 2026-12-15 it reported the unrelated `llama-embed` container (1,581 MiB) while xe-serve was the engine
// under test, so the row recorded a number for a process that was not serving.
//
// llama-cpp, ComfyUI and Xenithium run inside Docker, so their server processes live in a `docker-<id>.scope` cgroup
// rather than in the unit's own cgroup. Everything else runs natively and its cgroup is the unit's. Summing VmRSS over
// the cgroup covers both, and reports the whole engine rather than one lucky process name.
import { spawn } from "node:child_process";
import { sshHost } from "../ssh--run/ssh--run";

export interface ServerMemory {
  peakMiB: number | null;
  highWaterMiB: number | null;
}

export interface MemoryMonitor {
  stop(): Promise<ServerMemory>;
}

// The units a language or image engine can own. This mirrors SERVICES in server/usr/local/sbin/llama-model-switch;
// model--test.memory.test.ts asserts that, so a new service cannot be measured as the wrong process.
export const memoryUnits: readonly string[] = [
  "llama-cpp.service",
  "strata.service",
  "xenithium.service",
  "xe-serve.service",
  "arcis.service",
  "inferzero.service",
  "openvino-model-server.service",
  "comfyui.service",
  "comfyui-3d.service",
  "b-line.service",
];

// Units whose server is a Docker container. Xenithium is the exception: its runner names the container after the
// model it serves (xenithium-${XEN_SERVED_NAME}), so only its prefix can be matched. The arcis runner names its
// container too (arcis-${ARCIS_SERVED_NAME}), for the same reason.
const dockerUnits: readonly string[] = ["llama-cpp", "comfyui", "comfyui-3d", "xenithium", "arcis"];

// Resolves the cgroup that holds the engine's processes and then prints `rss <kB>` / `hwm <kB>` for it every 0.5s,
// for as long as the SSH session's parent is not init (the same keep-alive trick the probe always used).
//
// It prints nothing when it cannot name exactly one engine: no engine active, two engines somehow active at once, or
// a Docker unit with no container. A missing figure is honest; a figure for the wrong process is not.
export function memoryProbeScript(): string {
  const units = memoryUnits.map((unit) => `"${unit}"`).join(" ");
  const docker = dockerUnits.map((unit) => ` ${unit} `).join("");
  return `
unit=""
for u in ${units}; do
  if systemctl is-active --quiet "$u"; then
    if [ -n "$unit" ]; then exit 0; fi
    unit="$u"
  fi
done
[ -n "$unit" ] || exit 0
stem=\${unit%.service}
case "${docker}" in
  *" $stem "*)
    if [ "$stem" = "xenithium" ] || [ "$stem" = "arcis" ]; then
      filter="name=^$stem-"
    else
      filter="name=^$stem$"
    fi
    cid=$(docker ps -q --no-trunc --filter "$filter" | head -1)
    [ -n "$cid" ] || exit 0
    dir="/sys/fs/cgroup/system.slice/docker-$cid.scope"
    ;;
  *)
    dir="/sys/fs/cgroup$(systemctl show -p ControlGroup --value "$unit")"
    ;;
esac
while [ "$(ps -o ppid= -p $$ | tr -d ' ')" != 1 ]; do
  rss=0
  hwm=0
  for p in $(cat "$dir/cgroup.procs" 2>/dev/null); do
    r=$(sed -n 's/^VmRSS:[[:space:]]*\\([0-9]*\\).*/\\1/p' "/proc/$p/status" 2>/dev/null)
    h=$(sed -n 's/^VmHWM:[[:space:]]*\\([0-9]*\\).*/\\1/p' "/proc/$p/status" 2>/dev/null)
    rss=$((rss + \${r:-0}))
    hwm=$((hwm + \${h:-0}))
  done
  if [ "$rss" -gt 0 ]; then
    printf 'rss %d\\nhwm %d\\n' "$rss" "$hwm"
  fi
  sleep 0.5
done
`;
}

// Parses the probe's samples into MiB. The highest sample wins, so a process that grows and shrinks during the
// request still reports its peak.
export function parseMemorySamples(output: string): ServerMemory {
  const samples = (field: "rss" | "hwm"): number[] =>
    [...output.matchAll(new RegExp(`^${field} (\\d+)$`, "gm"))].map((match) => Number(match[1]) / 1024);
  const peak = samples("rss");
  const highWater = samples("hwm");
  return {
    peakMiB: peak.length ? Math.max(...peak) : null,
    highWaterMiB: highWater.length ? Math.max(...highWater) : null,
  };
}

// Starts the probe over SSH. A host that is not configured yields no figures at all rather than a failed benchmark:
// RAM is a diagnostic column, and .env may point at a server this workstation cannot reach by SSH.
export const monitorServerMemory = (configuredHost: string | undefined): MemoryMonitor => {
  if (configuredHost === undefined || configuredHost === "") {
    return { stop: async (): Promise<ServerMemory> => ({ peakMiB: null, highWaterMiB: null }) };
  }
  const host = sshHost();
  const child = spawn("ssh", ["-o", "BatchMode=yes", host, memoryProbeScript()], { stdio: ["ignore", "pipe", "ignore"] });
  let output = "";
  child.on("error", (): void => {});
  child.stdout.on("data", (chunk: Buffer): void => {
    output += chunk.toString();
  });
  return {
    stop: async (): Promise<ServerMemory> => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill();
        await new Promise<void>((resolve) => child.once("close", () => resolve()));
      }
      return parseMemorySamples(output);
    },
  };
}