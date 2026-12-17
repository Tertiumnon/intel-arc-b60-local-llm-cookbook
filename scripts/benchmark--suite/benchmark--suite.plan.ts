import { readFileSync } from "node:fs";
import path from "node:path";
import YAML from "yaml";
import { knobs as tunableKnobs } from "../engine--tune/engine--tune.knobs";
import type { Entry, Matrix, StepResult } from "./benchmark--suite.types";

/** The plan file's shape and its contents are checked here, before anything on the server is touched. */
export const parseMatrix = (raw: unknown): readonly Entry[] => {
  if (typeof raw !== "object" || raw === null || !Array.isArray((raw as Matrix).entries)) {
    throw new Error("The matrix must be an object with an 'entries' array - copy scripts/benchmark--suite/benchmark--suite.matrix.yml");
  }
  const entries = (raw as Matrix).entries;
  if (!entries.length) throw new Error("The matrix has no entries; add at least one configuration to measure");
  const presets = new Map(Object.entries(loadPresets(path.join(import.meta.dir, "..", "model--switch", "model--switch.preset.yml"))));
  const seen = new Set<string>();
  for (const entry of entries) {
    if (!entry.name || !/^[a-z0-9][a-z0-9._-]*$/.test(entry.name)) {
      throw new Error(`Every matrix entry needs a lowercase name of letters, digits, dots, dashes or underscores - got ${JSON.stringify(entry.name ?? "")}`);
    }
    if (seen.has(entry.name)) throw new Error(`Duplicate matrix entry ${entry.name}; names are used as result file names`);
    seen.add(entry.name);
    const preset = presets.get(entry.preset);
    if (!preset) throw new Error(`Unknown preset ${entry.preset} in ${entry.name} - run: bun run switch:list`);
    if (preset.context !== undefined && preset.context !== entry.context) {
      throw new Error(`Preset ${entry.preset} serves context ${preset.context}, but ${entry.name} asks for ${entry.context}; use the matching preset name`);
    }
    if (!entry.measure?.length) throw new Error(`Matrix entry ${entry.name} measures nothing; set "measure": ["speed"]`);
    for (const measure of entry.measure) {
      if (measure !== "speed" && measure !== "quality") throw new Error(`Matrix entry ${entry.name} has unknown measure ${String(measure)}; use "speed" or "quality"`);
    }
    for (const knob of entry.knobs ?? []) {
      if (!tunableKnobs.some((item) => item.knob === knob)) {
        throw new Error(`Matrix entry ${entry.name} names unknown SYCL knob ${knob}; the knobs are ${tunableKnobs.map((item) => item.knob).join(", ")}`);
      }
    }
    if ((entry.quality || entry.measure.includes("quality")) && entry.measure.includes("quality") && !entry.quality) {
      throw new Error(`Matrix entry ${entry.name} measures quality without options; add "quality": { "group": "basic" }`);
    }
    if (entry.iterations !== undefined && (!Number.isInteger(entry.iterations) || entry.iterations < 1)) {
      throw new Error(`Matrix entry ${entry.name} needs a positive integer "iterations", got ${String(entry.iterations)}`);
    }
  }
  return entries;
};

export const loadPresets = (file: string): Record<string, Record<string, unknown>> =>
  YAML.parse(readFileSync(file, "utf8")) as Record<string, Record<string, unknown>>;

/** Which engine a preset serves. The SYCL switches only reach llama.cpp, so the runner skips them elsewhere. */
export const presetService = (file: string, name: string): string => {
  const presets = loadPresets(file);
  const preset = presets[name];
  if (!preset) throw new Error(`Unknown preset ${name} - run: bun run switch:list`);
  const service = preset.service;
  if (typeof service !== "string" || !service) throw new Error(`Preset ${name} has no service in scripts/model--switch/model--switch.preset.yml`);
  return service;
};

/** The switches to put on the unit for one entry: clear everything first, then set what the entry asks for. */
export type Command = readonly [script: string, ...args: string[]];

/** Only the first element is a repository path; everything after it is an argument and must survive untouched. */
export const commandLine = (root: string, command: Command): readonly string[] => [path.join(root, "scripts", command[0]), ...command.slice(1)];

export const knobCommands = (entry: Entry): readonly Command[] => [
  ["engine--tune/engine--tune.ts", "reset"],
  ...(entry.knobs ?? []).map((name) => {
    const knob = tunableKnobs.find((item) => item.knob === name);
    if (!knob) throw new Error(`Unknown SYCL knob ${name} - the knobs are ${tunableKnobs.map((item) => item.knob).join(", ")}`);
    return ["engine--tune/engine--tune.ts", "set", `${knob.knob}=${knob.value}`] as const;
  }),
];

export const speedCommand = (entry: Entry): readonly [string, ...string[]] =>
  ["model--test/model--test.ts", ...(entry.noReasoning ? ["--no-reasoning"] : [])];

export const qualityCommand = (entry: Entry): readonly [string, ...string[]] => {
  const options = entry.quality ?? {};
  return [
    "model--quality/model--quality.ts",
    `--group=${options.group ?? "basic"}`,
    ...(options.limit ? [`--limit=${options.limit}`] : []),
    ...(options.maxTokens ? [`--max-tokens=${options.maxTokens}`] : []),
  ];
};

const number = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

/** Derive the row for one entry from the lines the sub-commands appended to test-results/runs.jsonl. */
export const summariseRuns = (runs: readonly Record<string, unknown>[]): Pick<StepResult, "speed" | "quality"> => {
  const speedLine = runs.find((run) => run.test === "speed");
  const speedSummary = speedLine?.summary as Record<string, unknown> | undefined;
  const qualityLines = runs.filter((run) => run.test === "quality");
  if (!speedLine && !qualityLines.length) return { speed: null, quality: null };
  return {
    speed: speedLine
      ? {
          decodeTokensPerSec: number(speedSummary?.decodeTokensPerSec) ?? Number.NaN,
          ttftMs: number(speedSummary?.ttftMs) ?? Number.NaN,
          prefillTokensPerSec: number(speedSummary?.prefillTokensPerSec),
        }
      : null,
    quality: qualityLines.length
      ? {
          pass: qualityLines.filter((run) => run.status === "pass").length,
          fail: qualityLines.filter((run) => run.status === "fail").length,
          incomplete: qualityLines.filter((run) => run.status === "incomplete").length,
          error: qualityLines.filter((run) => run.status === "error").length,
          tasks: qualityLines.length,
        }
      : null,
  };
};

const cell = (value: string): string => value.replaceAll("|", "\\|");

export const renderTable = (steps: readonly StepResult[]): string => {
  const head = [
    "| Configuration | Preset | Context | SYCL switches | Decode tok/s | TTFT ms | Prefill tok/s | Quality pass/fail | Status |",
    "|---|---|---:|---|---:|---:|---:|---|---|",
  ];
  const rows = steps.map((step) => {
    const knobText = step.knobs.length ? step.knobs.map((knob) => `${knob.knob}=${knob.value}`).join(" ") : "none";
    return `| ${cell(step.name)} | ${cell(step.preset)} | ${step.context} | ${cell(knobText)} | ${
      step.speed ? step.speed.decodeTokensPerSec.toFixed(2) : "-"
    } | ${step.speed ? Math.round(step.speed.ttftMs).toString() : "-"} | ${
      step.speed?.prefillTokensPerSec !== null && step.speed ? step.speed.prefillTokensPerSec.toFixed(1) : "-"
    } | ${step.quality ? `${step.quality.pass}/${step.quality.tasks}` : "-"} | ${cell(step.error ?? step.status)} |`;
  });
  return [...head, ...rows].join("\n");
};

/** Does a finished step from an earlier run describe the same measurement as this entry? Preset, context and every
 * knob have to match - reusing a row measured under different settings would put two experiments in one table. */
export const sameMeasurement = (step: StepResult, entry: Entry): boolean =>
  step.status === "done" &&
  step.preset === entry.preset &&
  step.context === entry.context &&
  JSON.stringify(step.knobs.map((knob) => `${knob.knob}=${knob.value}`)) ===
    JSON.stringify((entry.knobs ?? []).map((name) => {
      const knob = tunableKnobs.find((candidate) => candidate.knob === name);
      if (!knob) throw new Error(`Unknown SYCL knob ${name} - run bun run tune:list`);
      return `${knob.knob}=${knob.value}`;
    }));

export const renderPlan = (entries: readonly Entry[]): string =>
  entries
    .map((entry) => `${entry.name.padEnd(28)} ${entry.preset}@${entry.context}  knobs: ${entry.knobs?.length ? entry.knobs.join(",") : "none"}  measure: ${entry.measure.join("+")}`)
    .join("\n");