#!/usr/bin/env bun
import { spawn } from "node:child_process";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import YAML from "yaml";

// Usage (from the repository root):
//   bun run suite -- --dry-run                        show the plan and touch nothing
//   bun run suite                                     update the engines, then switch, tune and measure every entry
//   bun run suite -- --only=qwen4-baseline,sparsefa    a subset of the matrix
//   bun run suite -- --no-updates                     skip the engine update phase
//   bun run suite -- --matrix=plans/my-matrix.yml    your own plan file
//   bun run suite -- --keep-going                     carry on after a failing step instead of stopping
//   bun run suite -- --resume                         continue the newest run: finished rows are copied, not re-measured
//   bun run suite -- --resume=test-results/suite/<timestamp>   continue a specific run
//   bun run suite -- --yes                            do not ask for confirmation
//
// One command for the whole evening. It updates Strata, llama.cpp and Xenithium, then for every matrix entry it clears
// the SYCL switches, sets the ones that entry asks for, switches the model at its preset's context and runs the speed
// and quality suites against whatever came up. Results land in test-results/suite/<timestamp>/ as results.json and
// results.md; the sub-commands append to test-results/runs.jsonl themselves.
//
// This is the only command here that changes which service owns port 8080, so it confirms first, and it refuses to run
// while the repository's server/ mirror has drifted from the host - an old helper does not know the current knobs.

import { knobs } from "../engine--tune/engine--tune.knobs";
import { commandLine, sameMeasurement, knobCommands, parseMatrix, presetService, qualityCommand, renderPlan, renderTable, speedCommand, summariseRuns } from "./benchmark--suite.plan";
import type { Entry, StepResult, SuiteRun, UpdatePhase } from "./benchmark--suite.types";

const root = path.resolve(import.meta.dir, "../..");
const runsLog = path.join(root, "test-results", "runs.jsonl");
const presetsFile = path.join(root, "scripts", "model--switch", "model--switch.preset.yml");

const required = (name: string): string => {
  const value = Bun.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the root .env (copy .env.example to .env)`);
  return value;
};

type Options = { matrix: string; only: readonly string[]; updates: boolean; keepGoing: boolean; dryRun: boolean; yes: boolean; resume?: string | true };

const parseOptions = (argv: readonly string[]): Options => {
  const options: Options = { matrix: "scripts/benchmark--suite/benchmark--suite.matrix.yml", only: [], updates: true, keepGoing: false, dryRun: false, yes: false };
  for (const arg of argv) {
    if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--no-updates" || arg === "--skip-updates") options.updates = false;
    else if (arg === "--keep-going") options.keepGoing = true;
    else if (arg === "--yes") options.yes = true;
    else if (arg === "--resume") options.resume = true;
    else if (arg.startsWith("--resume=")) options.resume = arg.slice(9);
    else if (arg.startsWith("--matrix=")) options.matrix = arg.slice(9);
    else if (arg.startsWith("--only=")) options.only = arg.slice(7).split(",").map((name) => name.trim()).filter(Boolean);
    else throw new Error(`Unknown option ${arg}. Use --dry-run, --matrix=, --only=, --no-updates, --keep-going, --resume[=DIR] or --yes`);
  }
  return options;
};

import type { Command } from "./benchmark--suite.plan";

const run = async (command: Command, env: Record<string, string> = {}): Promise<{ code: number; output: string }> => {
  const proc = spawn("bun", [...commandLine(root, command)], { cwd: root, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const chunks: Buffer[] = [];
  proc.stdout?.on("data", (chunk: Buffer) => chunks.push(chunk));
  proc.stderr?.on("data", (chunk: Buffer) => chunks.push(chunk));
  const code = await new Promise<number>((resolve) => proc.on("close", (status) => resolve(status ?? 1)));
  return { code, output: Buffer.concat(chunks).toString("utf8") };
};

const echo = (text: string): void => {
  process.stdout.write(text.trim() ? `${text.trimEnd()}\n` : "");
};

const show = async (label: string, command: Command, env: Record<string, string> = {}): Promise<void> => {
  const suffix = Object.entries(env)
    .map(([key, value]) => `${key}=${value || "<empty>"}`)
    .join(" ");
  process.stdout.write(`\n== ${label}: bun scripts/${command.join(" ")}${suffix ? ` (${suffix})` : ""}\n`);
  const result = await run(command, env);
  echo(result.output);
  if (result.code !== 0) throw new Error(`${label} failed with exit ${result.code}`);
};

const logSize = async (): Promise<number> => {
  try {
    return (await stat(runsLog)).size;
  } catch {
    return 0;
  }
};

const appendedRuns = async (from: number): Promise<readonly Record<string, unknown>[]> => {
  let text = "";
  try {
    text = (await readFile(runsLog, "utf8")).slice(from);
  } catch {
    return [];
  }
  return text.split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown>);
};

const suiteRoot = path.join(root, "test-results", "suite");

/** The newest folder that holds a saved run, by name - the folders are timestamped, so sorting them sorts time. */
const latestRunFolder = async (): Promise<string | null> => {
  let names: string[];
  try {
    names = await readdir(suiteRoot);
  } catch {
    return null;
  }
  for (const name of names.sort().reverse()) {
    const candidate = path.join(suiteRoot, name, "results.json");
    try {
      await readFile(candidate);
      return candidate;
    } catch {
      continue;
    }
  }
  return null;
};

const resumedSteps = async (resume: string | true): Promise<{ file: string; steps: readonly StepResult[] }> => {
  const file = typeof resume === "string" ? (path.isAbsolute(resume) ? path.join(resume, "results.json") : path.join(root, resume, "results.json")) : await latestRunFolder();
  if (!file) throw new Error("--resume needs an earlier run: test-results/suite/ is empty, or pass --resume=<folder or path to results.json>");
  let raw: string;
  try {
    raw = await readFile(file, "utf8");
  } catch {
    throw new Error(`No saved run at ${file} - list what exists with: ls test-results/suite`);
  }
  const parsed = JSON.parse(raw) as SuiteRun;
  if (!Array.isArray(parsed.steps)) throw new Error(`${file} is not a benchmark-suite results.json - pass the folder a previous run wrote`);
  return { file, steps: parsed.steps };
};

const confirm = async (plan: readonly Entry[], updates: boolean): Promise<boolean> => {
  process.stdout.write(
    `This will ${updates ? "update Strata, llama.cpp and Xenithium, then " : ""}move port 8080 between ${plan.length} configurations:\n${renderPlan(plan)}\nContinue? [y/N] `,
  );
  const answer = await new Promise<string>((resolve) => process.stdin.once("data", (chunk) => resolve(String(chunk))));
  return ["y", "yes"].includes(answer.trim().toLowerCase());
};

const record = async (phase: string, command: Command): Promise<UpdatePhase> => {
  process.stdout.write(`\n== ${phase}: bun scripts/${command.join(" ")}\n`);
  const result = await run(command);
  echo(result.output);
  return { phase, args: command.slice(1), exitCode: result.code, ok: result.code === 0, output: result.output };
};

const updatePhase = async (): Promise<UpdatePhase[]> => {
  const versions: Command = ["engine--versions/engine--versions.ts"];
  const phases: UpdatePhase[] = [await record("versions before", versions)];
  for (const [name, script] of [
    ["llama.cpp image", "llama--update/llama--update.ts"],
    ["Strata source", "strata--update/strata--update.ts"],
    ["Xenithium checkout", "xenithium--update/xenithium--update.ts"],
  ] as const) {
    phases.push(await record(name, [script]));
  }
  phases.push(await record("versions after", versions));
  return phases;
};

const knobValue = (name: string): string => {
  const knob = knobs.find((entry) => entry.knob === name);
  if (!knob) throw new Error(`Unknown SYCL knob ${name} - run bun run tune:list`);
  return knob.value;
};

// SPEED_TEST_MODEL is emptied so the speed test measures whatever just came up instead of a stale .env value.
const measure = async (entry: Entry): Promise<Pick<StepResult, "speed" | "quality" | "runs">> => {
  const from = await logSize();
  if (entry.measure.includes("speed")) await show(`speed test for ${entry.name}`, speedCommand(entry), { SPEED_TEST_MODEL: "" });
  if (entry.measure.includes("quality")) await show(`quality suite for ${entry.name}`, qualityCommand(entry));
  const runs = await appendedRuns(from);
  return { ...summariseRuns(runs), runs };
};

const save = async (folder: string, suite: SuiteRun): Promise<void> => {
  await writeFile(path.join(folder, "results.json"), `${JSON.stringify(suite, null, 2)}\n`);
  await writeFile(
    path.join(folder, "results.md"),
    `# Benchmark suite ${suite.startedAt}${suite.resumedFrom ? `\n\nResumed from ${suite.resumedFrom}; its finished rows were not re-measured.` : ""}\n\nUpdates: ${suite.updates.map((phase) => `${phase.phase}: ${phase.ok ? "ok" : `FAILED (${phase.exitCode})`}`).join(", ") || "skipped"}\n\n${renderTable(suite.steps)}\n`,
  );
};

const main = async (): Promise<void> => {
  required("AI_SSH_HOST");
  required("AI_API_KEY");
  const options = parseOptions(process.argv.slice(2));
  const matrixFile = path.isAbsolute(options.matrix) ? options.matrix : path.join(root, options.matrix);
  let raw: string;
  try {
    raw = await readFile(matrixFile, "utf8");
  } catch {
    throw new Error(`No plan file at ${matrixFile} - copy scripts/benchmark--suite/benchmark--suite.matrix.yml and edit it`);
  }
  const all = parseMatrix(YAML.parse(raw));
  const plan = options.only.length ? all.filter((entry) => options.only.includes(entry.name)) : all;
  if (!plan.length) throw new Error(`--only= matched none of the matrix entries: ${all.map((entry) => entry.name).join(", ")}`);
  const carried = options.resume ? await resumedSteps(options.resume) : null;
  // Only a row that describes the same measurement as its matrix entry may be reused; everything else is measured again.
  const reuseOf = (entry: Entry): StepResult | undefined => carried?.steps.find((step) => step.name === entry.name && sameMeasurement(step, entry));
  const todo = carried ? plan.filter((entry) => !reuseOf(entry)) : [...plan];
  if (carried) process.stdout.write(`Resuming ${path.basename(path.dirname(carried.file))}: ${plan.length - todo.length} finished configuration(s) are copied, ${todo.length} left to measure.\n`);
  process.stdout.write(`${carried ? "Left to measure:" : "Plan:"}\n${renderPlan(todo)}\n\n`);
  if (options.dryRun) {
    process.stdout.write("--dry-run: nothing was changed.\n");
    return;
  }
  const drift = await run(["server--install/server--install.ts"]);
  if (drift.code !== 0) {
    throw new Error(`The server/ mirror differs from the host, so switches and knobs could use an old helper. Install it first: bun run install:server -- --apply\n${drift.output.trim()}`);
  }
  if (carried) {
    if (!todo.length) throw new Error("Every configuration in this plan is already measured - nothing to do; edit the matrix, or delete the run folder under test-results/suite");
    // A resumed run continues measuring; re-running the update phase would invalidate the rows it is copying.
    options.updates = false;
  }
  if (!process.stdin.isTTY && !options.yes) throw new Error("This command moves port 8080 between services and cannot ask here - run it in a terminal or pass --yes");
  if (!options.yes && !(await confirm(todo, options.updates))) throw new Error("Aborted at the confirmation prompt; pass --yes to skip it");

  const startedAt = new Date().toISOString();
  const folder = path.join(root, "test-results", "suite", startedAt.replace(/[:.]/g, "-"));
  await mkdir(folder, { recursive: true });
  const carriedSteps: readonly StepResult[] = carried ? plan.flatMap((entry) => (reuseOf(entry) ? [reuseOf(entry) as StepResult] : [])) : [];
  const suite: SuiteRun = {
    suite: "benchmark-suite",
    startedAt,
    finishedAt: null,
    updates: [],
    steps: [...carriedSteps],
    ...(carried ? { resumedFrom: path.relative(root, path.dirname(carried.file)) } : {}),
  };
  await writeFile(path.join(folder, "plan.json"), `${JSON.stringify({ options, entries: todo }, null, 2)}\n`);

  if (options.updates) {
    try {
      suite.updates = await updatePhase();
    } catch (error) {
      process.stderr.write(`Update phase failed: ${error instanceof Error ? error.message : String(error)}\n`);
      if (!options.keepGoing) throw error;
    }
  }

  for (const entry of todo) {
    const step: StepResult = {
      name: entry.name,
      preset: entry.preset,
      context: entry.context,
      knobs: (entry.knobs ?? []).map((name) => ({ knob: name, value: knobValue(name) })),
      status: "planned",
      startedAt: new Date().toISOString(),
      finishedAt: null,
      speed: null,
      quality: null,
      runs: [],
      error: null,
    };
    suite.steps.push(step);
    try {
      const service = presetService(presetsFile, entry.preset);
      const commands = service === "llama" ? knobCommands(entry) : [];
      if (service !== "llama") process.stdout.write(`
== ${entry.name}: ${service} ignores the SYCL switches, so the unit is left alone
`);
      for (const command of commands) await show(`${entry.name}: SYCL switches`, command);
      await show(`${entry.name}: switch model`, ["model--switch/model--switch.ts", `--preset=${entry.preset}`]);
      Object.assign(step, await measure(entry));
      step.status = "done";
    } catch (error) {
      step.status = "failed";
      step.error = error instanceof Error ? error.message : String(error);
      process.stderr.write(`${step.name}: ${step.error}\n`);
      step.finishedAt = new Date().toISOString();
      await save(folder, suite);
      if (!options.keepGoing) throw error;
      continue;
    }
    step.finishedAt = new Date().toISOString();
    process.stdout.write(
      `\n${step.name}: decode ${step.speed ? step.speed.decodeTokensPerSec.toFixed(2) : "-"} tok/s, TTFT ${
        step.speed ? Math.round(step.speed.ttftMs).toString() : "-"
      } ms, quality ${step.quality ? `${step.quality.pass}/${step.quality.tasks}` : "-"}\n`,
    );
    await save(folder, suite);
  }

  suite.finishedAt = new Date().toISOString();
  await save(folder, suite);
  const failed = suite.steps.filter((step) => step.status === "failed").length;
  process.stdout.write(`\nSaved to test-results/suite/${path.basename(folder)}/results.md and results.json\n`);
  const brokenUpdates = suite.updates.filter((phase) => !phase.ok).length;
  if (failed || brokenUpdates) {
    throw new Error(`${failed} of ${suite.steps.length} configurations and ${brokenUpdates} of ${suite.updates.length} update steps failed - see test-results/suite/${path.basename(folder)}/results.md`);
  }
};

await main().catch((error: Error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});