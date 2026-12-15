import { expect, test } from "bun:test";

import { memoryProbeScript, memoryUnits, parseMemorySamples } from "./model--test.memory";

test("the memory probe reads the processes of the engine unit, not a process name", async () => {
  // 2026-12-15: the probe ran `pgrep -x llama-server`, which matched the unrelated llama-embed container while
  // xe-serve was serving, so a Qwen4-EXL3 row recorded 1,581 MiB for a process that was not running the model.
  const script = memoryProbeScript();
  expect(script).not.toContain("pgrep");
  for (const unit of memoryUnits) {
    expect(script, unit).toContain(`"${unit}"`);
  }
  // Docker-backed engines are reached through their container scope; the rest through the unit's own cgroup.
  expect(script).toContain("docker-$cid.scope");
  expect(script).toContain("systemctl show -p ControlGroup");
  expect(script).toContain("cgroup.procs");
  expect(script).toContain("VmRSS");
  expect(script).toContain("VmHWM");
  // Xenithium and arcis name their container after the model, so only their prefix can be matched.
  expect(script).toContain('if [ "$stem" = "xenithium" ] || [ "$stem" = "arcis" ]; then');
  expect(script).toContain('filter="name=^$stem-"');
});

test("every unit the probe knows is a service the root helper can start", async () => {
  const helper = await Bun.file("server/usr/local/sbin/llama-model-switch").text();
  const map = /SERVICES[^=]*=\s*\{([^}]*)\}/.exec(helper)?.[1] ?? "";
  const units = [...map.matchAll(/"([a-z0-9-]+\.service)"/g)].map((match) => match[1]);
  expect(units.length).toBeGreaterThan(0);
  for (const unit of memoryUnits) {
    expect(units, unit).toContain(unit);
  }
  for (const unit of units) {
    expect(memoryUnits, unit).toContain(unit);
  }
});

test("memory samples become MiB, and no samples become no figure", () => {
  expect(parseMemorySamples("rss 2954228\nhwm 3000000\nrss 2900000\nhwm 3000000\n")).toEqual({
    peakMiB: 2884.98828125,
    highWaterMiB: 2929.6875,
  });
  // Two engines active at once, or a Docker unit whose container is gone: the probe prints nothing.
  expect(parseMemorySamples("")).toEqual({ peakMiB: null, highWaterMiB: null });
});