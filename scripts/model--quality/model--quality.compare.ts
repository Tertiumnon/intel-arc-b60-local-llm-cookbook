#!/usr/bin/env bun
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { loadYaml } from "../yaml/yaml";
import { contextHeadroom, defaultContextFor, defaultMaxTokens, sampling } from "./model--quality.constants";
import { reasoningSupportFor, resolveEfforts } from "./model--quality.reasoning";
import { updateComparisonPage } from "./model--quality.report";
import type { Comparison, ComparisonRow, Task } from "./model--quality.types";
import { codingArgs, codingModels } from "../model--switch/model--switch.coding";

type Choice = ReturnType<typeof codingModels>[number];

// Prompt target per allocation, derived from the same formula the quality runner uses for its default: the rung minus
// the shared output cap and the template headroom. Only sizes the context ladder serves are listed; checkContext below
// compares against what the server reports.
const ladder = [65536, 131072, 262144] as const;
const inputs: Record<number, number> = Object.fromEntries(ladder.map((allocation) => [allocation, defaultContextFor(allocation, defaultMaxTokens)]));

const run = async (args: string[]): Promise<{ code: number; output: string }> => {
  const child = Bun.spawn([process.execPath, ...args], { stdout: "pipe", stderr: "pipe" });
  const stream = async (source: ReadableStream<Uint8Array>, target: NodeJS.WriteStream): Promise<string> => {
    let output = "";
    const reader = source.getReader();
    for (let next = await reader.read(); !next.done; next = await reader.read()) {
      const text = new TextDecoder().decode(next.value);
      output += text;
      target.write(text);
    }
    return output;
  };
  const [out, , code] = await Promise.all([stream(child.stdout, process.stdout), stream(child.stderr, process.stderr), child.exited]);
  return { code, output: out };
};

const checkContext = async (allocation: number): Promise<void> => {
  const base = Bun.env.AI_API_URL;
  const key = Bun.env.AI_API_KEY;
  if (!base || !key) throw new Error("Missing AI_API_URL or AI_API_KEY - set them in .env");
  const response = await fetch(`${base.replace(/\/+$/, "")}/models`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error(`Model discovery failed (HTTP ${response.status})`);
  // llama.cpp and Strata report meta.n_ctx; Xenithium reports max_model_len (its per-slot context, one slot here).
  const data = await response.json() as { data?: Array<{ meta?: { n_ctx?: number }; max_model_len?: number }> };
  if ((data.data?.[0]?.meta?.n_ctx ?? data.data?.[0]?.max_model_len) !== allocation) throw new Error(`Model did not report the requested ${allocation} context - check the server`);
};

const main = async (): Promise<void> => {
  // The complex tier's size comes from the task file, so a tier that grows or shrinks moves the default and the
  // bound with it instead of leaving --limit pointing at tasks that do not exist.
  const all = await loadYaml<Task[]>(path.join(import.meta.dir, "model--quality.task.yml"));
  const complexTasks = all.filter((task) => task.group === "complex");
  if (!complexTasks.length) throw new Error("No complex tasks in model--quality.task.yml - the comparison has nothing to measure");
  const options = new Map<string, string>();
  for (const arg of process.argv.slice(2)) {
    const match = /^--(allocation|effort|limit|temperature|models|seed|max-tokens)=(.+)$/.exec(arg);
    if (!match || options.has(match[1])) throw new Error(`Use --allocation=${Object.keys(inputs).join("|")} [--effort=low|medium|high|xhigh] [--limit=1..${complexTasks.length}] [--temperature=0..2] [--seed=positive-integer] [--max-tokens=N] [--models=text]`);
    options.set(match[1], match[2]);
  }
  const allocation = Number(options.get("allocation"));
  if (!Object.hasOwn(inputs, allocation)) throw new Error(`Choose --allocation=${Object.keys(inputs).join(", ")}`);
  const effort = options.has("effort") ? options.get("effort")! : "low";
  const limit = options.has("limit") ? Number(options.get("limit")) : complexTasks.length;
  const temperature = options.has("temperature") ? Number(options.get("temperature")) : sampling.temperature;
  // The prompt target fills the rung leaving the shared default cap, so the default cap is the shared default rather
  // than whatever room is left: at 65,536 that is 65,536 - 48,896 - 256 = 16,384, which clears the 9,714 tokens the
  // largest task needs. An explicit --max-tokens is validated against the same arithmetic.
  const room = allocation - inputs[allocation]! - contextHeadroom;
  const maxTokens = options.has("max-tokens") ? Number(options.get("max-tokens")) : room;
  if (!Number.isInteger(maxTokens) || maxTokens < 1 || inputs[allocation]! + maxTokens + contextHeadroom > allocation) throw new Error("Invalid --max-tokens - leave room for the prompt and template");
  const seed = options.has("seed") ? Number(options.get("seed")) : sampling.seed;
  if (!Number.isSafeInteger(seed) || seed < 1) throw new Error("Invalid --seed - choose a positive integer");
  if (!["low", "medium", "high", "xhigh"].includes(effort) || !Number.isInteger(limit) || limit < 1 || limit > complexTasks.length || !Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new Error("Invalid effort, limit or temperature - see benchmark usage");
  const presets = await loadYaml<Parameters<typeof codingModels>[0]>(path.join(import.meta.dir, "../model--switch/model--switch.preset.yml"));
  const choices: Choice[] = codingModels(presets).filter((choice) => !options.has("models") || choice.label.toLowerCase().includes(options.get("models")!.toLowerCase()));
  if (!choices.length) throw new Error("No model choices match --models - check switch:coding");
  const directory = path.resolve("test-results/quality");
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `comparison-${new Date().toISOString().replace(/[:.]/g, "-")}-${randomUUID()}.json`);
  const rows: ComparisonRow[] = [];
  const comparison: Comparison = { completedAt: "", allocation, promptTarget: inputs[allocation], effort, limit, sampling: { ...sampling, temperature, seed }, maxTokens, filter: options.has("models") ? options.get("models")! : null, tasks: complexTasks.slice(0, limit).map((task) => task.id), rows };
  if (comparison.tasks.length !== limit) throw new Error("Not enough complex tasks - check model--quality.task.yml");
  const page = path.resolve("content/results.md");
  updateComparisonPage(await readFile(page, "utf8"), comparison);
  const save = async (): Promise<void> => {
    await writeFile(`${file}.tmp`, JSON.stringify({ suiteVersion: 4, ...comparison }, null, 2) + "\n");
    await rename(`${file}.tmp`, file);
    const heading = `# Complex model comparison\n\nAllocation: ${allocation}; prompt target: ${inputs[allocation]}; output cap: ${maxTokens}; effort: ${effort}; temperature: ${temperature}; seed: ${seed}.\n\n`;
    const table = rows.map((row) => `| ${row.model} | ${row.switchExit === null ? "switching" : row.switchExit !== 0 ? "switch error" : row.qualityExit === null ? "running" : row.qualityExit !== 0 ? "incomplete/error" : "complete"} | ${row.passed} | ${row.failed} | ${row.incomplete} | ${row.errors} | ${row.seconds} |`).join("\n");
    await writeFile(file.replace(/\.json$/, ".md"), `${heading}| Model and approach | Status | Pass | Fail | Incomplete | Error | Seconds |\n|---|---|---:|---:|---:|---:|---:|\n${table}\n`);
  };
  process.stdout.write(`Comparing ${choices.length} approaches: allocation ${allocation}, prompt target ${inputs[allocation]}, ${limit} tasks, ${effort}, temperature ${temperature}. Client config is unchanged; restore your model after the run.\n`);
  for (const choice of choices) {
    process.stdout.write(`\n${choice.label}\n`);
    const plan = resolveEfforts([effort], choice.label);
    const row: ComparisonRow = { model: choice.label, switchExit: null, qualityExit: null, resultFile: "", passed: 0, failed: 0, incomplete: 0, errors: 0, seconds: 0, completionTokens: 0, inputMin: null, inputMax: null, note: "" };
    rows.push(row);
    // Ask for a level the chat template does not have and the run measures nothing; skip the model instead of
    // switching to it. Verify the template and update model--quality.reasoning.ts before comparing at that level.
    if (!plan.efforts.length) {
      row.note = `skipped: ${plan.note}`;
      process.stdout.write(`${row.note}
Its template is only known to accept ${(reasoningSupportFor(choice.label).efforts ?? []).join(", ") || "no verified level"}.
`);
      await save();
      continue;
    }
    if (plan.note) {
      row.note = plan.note;
      process.stdout.write(`${plan.note} The suite runs once without reasoning_effort, so this row is not comparable at ${effort}.
`);
    }
    await save();
    const switched = await run(["scripts/model--switch/model--switch.ts", ...codingArgs(choice, allocation), "--benchmark"]);
    row.switchExit = switched.code;
    await save();
    if (switched.code === 0) {
      try {
        await checkContext(allocation);
      } catch (error) {
        row.qualityExit = 1;
        row.errors = 1;
        row.note = error instanceof Error ? error.message : "Model context check failed";
        process.stderr.write(`${row.note}\n`);
        await save();
        continue;
      }
      const quality = await run(["scripts/model--quality/model--quality.ts", "--group=complex", `--context=${inputs[allocation]}`, `--efforts=${plan.efforts.join(",")}`, `--limit=${limit}`, `--temperature=${temperature}`, `--seed=${seed}`, `--max-tokens=${maxTokens}`]);
      row.qualityExit = quality.code;
      row.resultFile = /Saved: (.+)/.exec(quality.output)?.[1]?.trim() ?? "";
      if (row.resultFile) {
        const result = JSON.parse(await readFile(row.resultFile, "utf8")) as { results: { status: string; seconds: number; completionTokens: number | null; promptTokens: number | null }[] };
        const inputCounts = result.results.map((item) => item.promptTokens).filter((value): value is number => value !== null);
        if (inputCounts.length) {
          row.inputMin = Math.min(...inputCounts);
          row.inputMax = Math.max(...inputCounts);
        }
        row.passed = result.results.filter((item) => item.status === "pass").length;
        row.failed = result.results.filter((item) => item.status === "fail").length;
        row.incomplete = result.results.filter((item) => item.status === "incomplete").length;
        row.errors = result.results.filter((item) => item.status === "error").length;
        row.seconds = Math.round(result.results.reduce((sum, item) => sum + item.seconds, 0) * 10) / 10;
        row.completionTokens = result.results.reduce((sum, item) => sum + (item.completionTokens ?? 0), 0);
      }
    }
    await save();
  }
  comparison.completedAt = new Date().toISOString();
  await save();
  const pageContent = updateComparisonPage(await readFile(page, "utf8"), comparison);
  const pageTemp = `${page}.${randomUUID()}.tmp`;
  await writeFile(pageTemp, pageContent);
  await rename(pageTemp, page);
  process.stdout.write(`\nComparison saved: ${file}; updated content/results.md\nRestore your model with bun run switch:coding.\n`);
  if (rows.some((row) => row.switchExit !== 0 || row.qualityExit !== 0)) process.exitCode = 1;
};

await main().catch((error: Error) => {
  process.stderr.write(`Comparison failed: ${error.message}\n`);
  process.exitCode = 1;
});
