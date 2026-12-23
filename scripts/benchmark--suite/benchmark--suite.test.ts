import { expect, test } from "bun:test";
import path from "node:path";

import { loadYaml } from "../yaml/yaml";
import { knobs } from "../engine--tune/engine--tune.knobs";
import { commandLine, sameMeasurement, knobCommands, parseMatrix, presetService, qualityCommand, renderPlan, renderTable, speedCommand, summariseRuns } from "./benchmark--suite.plan";
import type { Entry, StepResult } from "./benchmark--suite.types";

const presetsFile = path.join(import.meta.dir, "..", "..", "profiles", "model--switch.preset.yml");
const shipped = await loadYaml<unknown>(path.join(import.meta.dir, "..", "..", "profiles", "benchmark--suite.matrix.yml"));

test("the shipped matrix parses against the real presets", () => {
  const entries = parseMatrix(shipped);
  expect(entries.length).toBeGreaterThan(0);
  for (const entry of entries) expect(presetService(presetsFile, entry.preset)).toBeTypeOf("string");
});

test("a preset that serves another context is refused instead of silently measured", () => {
  expect(() => parseMatrix({ entries: [{ name: "wrong", preset: "terse", context: 65536, knobs: [], measure: ["speed"] }] })).toThrow("serves context 131072");
  expect(() => parseMatrix({ entries: [{ name: "missing", preset: "nope", context: 131072, knobs: [], measure: ["speed"] }] })).toThrow("bun run switch:list");
});

test("an unknown knob or an entry that measures nothing fails before any switch", () => {
  expect(() => parseMatrix({ entries: [{ name: "k", preset: "terse", context: 131072, knobs: ["sparse-fa"], measure: ["speed"] }] })).toThrow(knobs.map((knob) => knob.knob).join(", "));
  expect(() => parseMatrix({ entries: [{ name: "none", preset: "terse", context: 131072, knobs: [], measure: [] }] })).toThrow("measures nothing");
  expect(() => parseMatrix({ entries: [{ name: "q", preset: "terse", context: 131072, knobs: [], measure: ["quality"] }] })).toThrow('"group"');
  expect(() => parseMatrix({ entries: [] })).toThrow("no entries");
});

test("duplicate names are refused because they become result rows", () => {
  const entries = [
    { name: "same", preset: "terse", context: 131072, knobs: [], measure: ["speed"] as const },
    { name: "same", preset: "terse:no-mtp", context: 131072, knobs: [], measure: ["speed"] as const },
  ];
  expect(() => parseMatrix({ entries })).toThrow("Duplicate matrix entry same");
});

test("one entry produces a reset and then only the switches it names", () => {
  const bare = knobCommands({ name: "a", preset: "terse", context: 131072, knobs: [], measure: ["speed"] });
  expect(bare).toEqual([["engine--tune/engine--tune.ts", "reset"]]);
  const tuned = knobCommands({ name: "b", preset: "terse", context: 131072, knobs: ["sparsefa", "mmid-schedule"], measure: ["speed"] });
  expect(tuned.map((command) => command.slice(1))).toEqual([
    ["reset"],
    ["set", "sparsefa=1"],
    ["set", "mmid-schedule=3"],
  ]);
});

test("measurement commands carry the group and the reasoning flag", () => {
  const speed = speedCommand({ name: "s", preset: "terse", context: 131072, knobs: [], measure: ["speed"], noReasoning: true });
  expect(speed[0]).toBe("model--test/model--test.ts");
  expect(speed).toContain("--no-reasoning");
  const quality = qualityCommand({ name: "q", preset: "terse", context: 131072, knobs: [], measure: ["quality"], quality: { group: "complex", limit: 3 } });
  expect(quality).toEqual(["model--quality/model--quality.ts", "--group=complex", "--limit=3"]);
});

test("results come from the lines the sub-commands appended", () => {
  const runs = [
    { test: "speed", summary: { decodeTokensPerSec: 12.5, ttftMs: 640.2, prefillTokensPerSec: 91.7 } },
    { test: "quality", status: "pass" },
    { test: "quality", status: "fail" },
    { test: "quality", status: "incomplete" },
  ];
  expect(summariseRuns(runs)).toEqual({
    speed: { decodeTokensPerSec: 12.5, ttftMs: 640.2, prefillTokensPerSec: 91.7 },
    quality: { pass: 1, fail: 1, incomplete: 1, error: 0, tasks: 3 },
  });
  expect(summariseRuns([])).toEqual({ speed: null, quality: null });
  expect(summariseRuns([{ test: "quality", status: "error" }])!.quality).toEqual({ pass: 0, fail: 0, incomplete: 0, error: 1, tasks: 1 });
});

test("the saved table shows the switches and survives a pipe in a name", () => {
  const steps: StepResult[] = [
    {
      name: "one",
      preset: "terse",
      context: 131072,
      knobs: [{ knob: "sparsefa", value: "1" }],
      status: "done",
      startedAt: null,
      finishedAt: null,
      speed: { decodeTokensPerSec: 12.345, ttftMs: 640.6, prefillTokensPerSec: 91.75 },
      quality: { pass: 2, fail: 0, incomplete: 0, error: 0, tasks: 2 },
      runs: [],
      error: null,
    },
    {
      name: "failed | step",
      preset: "terse",
      context: 131072,
      knobs: [],
      status: "failed",
      startedAt: null,
      finishedAt: null,
      speed: null,
      quality: null,
      runs: [],
      error: "switch model failed with exit 1",
    },
  ];
  const table = renderTable(steps);
  expect(table).toContain("| one | terse | 128 | sparsefa=1".replace("128", "131072"));
  expect(table).toContain("| 12.35 | 641 | 91.8 | 2/2 | done |");
  expect(table).toContain("failed \\| step");
  const planned: Entry = { name: "one", preset: "terse", context: 131072, knobs: ["sparsefa"], measure: ["speed"] };
  expect(renderPlan([planned])).toContain("qwen4" .replace("qwen4", "sparsefa"));
});

test("only the script path is resolved; arguments reach the child untouched", () => {
  // The 2026-12-14 run passed every element through path.join, so `reset` arrived as scripts/reset.
  const line = commandLine("/srv/repo", ["engine--tune/engine--tune.ts", "set=xmx-gather-types=0"]);
  expect(line).toEqual([path.join("/srv/repo", "scripts", "engine--tune/engine--tune.ts"), "set=xmx-gather-types=0"]);
  expect(commandLine("/srv/repo", ["model--quality/model--quality.ts", "--group=complex", "--limit=3"]).slice(1)).toEqual(["--group=complex", "--limit=3"]);
});

test("presetService names the engine and refuses an unknown preset", () => {
  expect(presetService(presetsFile, "qwen4-35b")).toBe("llama");
  expect(presetService(presetsFile, "qwen4-strata:ctx128k")).toBe("strata");
  expect(() => presetService(presetsFile, "not-a-preset")).toThrow("bun run switch:list");
});
const measured = (entry: Entry, overrides: Partial<StepResult> = {}): StepResult => ({
  name: entry.name,
  preset: entry.preset,
  context: entry.context,
  knobs: (entry.knobs ?? []).map((name) => ({ knob: name, value: "1" })),
  status: "done",
  startedAt: null,
  finishedAt: null,
  speed: { decodeTokensPerSec: 30, ttftMs: 200, prefillTokensPerSec: 250 },
  quality: null,
  runs: [],
  error: null,
  ...overrides,
});

test("--resume reuses only rows that measured the same thing", () => {
  const entries = parseMatrix(shipped);
  const plain = entries[0]!;
  const tuned = entries.find((entry) => (entry.knobs ?? []).length > 0)!;
  expect(sameMeasurement(measured(plain), plain)).toBeTrue();
  // A failed step was never measured, so it has to run again.
  expect(sameMeasurement(measured(plain, { status: "failed" }), plain)).toBeFalse();
  // Different context, preset or knob means a different experiment - measure it again.
  expect(sameMeasurement(measured(plain, { context: 65536 }), plain)).toBeFalse();
  expect(sameMeasurement(measured(plain, { preset: "qwen4-35b" }), plain)).toBeFalse();
  expect(sameMeasurement(measured(tuned, { knobs: [] }), tuned)).toBeFalse();
  expect(sameMeasurement(measured(tuned), tuned)).toBeTrue();
});
