#!/usr/bin/env bun
// Import externally sourced coding tasks into model--quality.task.yml. The shipped suite is nine verified tasks - three
// easy, three medium, three complex - and imported tasks join it as the `sourced` group, which orderTasks runs last
// (index 4). Nothing imported has been verified on this server, so an imported suite is a wider survey, not a
// comparable score: keep it out of the recorded results or mark the run clearly. Appending also fails
// `bun test scripts/model--quality`, which guards the nine-task suite - that failure is the review step, so decide
// whether the wider file is what you want before committing it.
//
// The default source is nuprl/MultiPL-E, config humaneval-ts: HumanEval translated to TypeScript with a test file per
// task. The `tests` column is a complete TypeScript test file - exactly what the sandbox writes to checks.ts - so it
// needs no adaptation. Run with --dry-run to preview, or --source=<config> for another MultiPL-E config.

import path from "node:path";

import { loadYaml, dumpYaml } from "../yaml/yaml";

type Row = { name: string; prompt: string; tests: string; language?: string };
type Task = { id: string; kind: "code" | "commit"; group?: string; prompt: string; tests?: string; symbol?: string; source?: string };

const TASKS = path.join(import.meta.dir, "..", "model--quality", "model--quality.task.yml");
const DATASETS = "https://datasets-server.huggingface.co/rows";

const slugify = (name: string): string => name
  // HumanEval names are `HumanEval_12_has_close_elements`; keep the readable tail and drop the counter. The prefix is
  // capitalised, so the strip has to be case-insensitive or the counter survives into the id.
  .replace(/^humaneval_\d+_/i, "")
  .replace(/_/g, "-")
  .toLowerCase();

const symbolFor = (prompt: string): string | undefined =>
  // HumanEval prompts carry the signature: `function has_close_elements(numbers: number[], threshold: number): boolean {`
  /function\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(prompt)?.[1];

const fetchRows = async (config: string): Promise<Row[]> => {
  const rows: Row[] = [];
  let offset = 0;
  for (;;) {
    const url = `${DATASETS}?dataset=nuprl/MultiPL-E&config=${config}&split=test&offset=${offset}&length=100`;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`datasets-server returned HTTP ${response.status} for ${config}`);
    const body = await response.json() as { rows?: Array<{ row: Row }>; }
    const page = body.rows ?? [];
    for (const entry of page) rows.push(entry.row);
    if (page.length < 100) break;
    offset += 100;
  }
  return rows;
};

const main = async (): Promise<void> => {
  const args = process.argv.slice(2);
  const dryRun = args.includes("--dry-run");
  const config = args.find((arg) => arg.startsWith("--source="))?.slice("--source=".length) ?? "humaneval-ts";
  const existing = await loadYaml<Task[]>(TASKS);
  const taken = new Set(existing.map((task) => task.id));
  const rows = await fetchRows(config);
  const added: Task[] = [];
  for (const row of rows) {
    const id = slugify(row.name);
    if (taken.has(id)) continue;
    taken.add(id);
    added.push({ id, kind: "code", group: "sourced", prompt: row.prompt, tests: row.tests, symbol: symbolFor(row.prompt), source: `nuprl/MultiPL-E ${config}` });
  }
  if (!added.length) {
    console.log(`No new tasks from ${config} - ${rows.length} rows, all already present.`);
    return;
  }
  if (dryRun) {
    console.log(`Dry run: ${added.length} new tasks from ${config}.`);
    for (const task of added.slice(0, 5)) console.log(`  ${task.id}  tests=${task.tests ? task.tests.split("\n").length : 0} lines`);
    if (added.length > 5) console.log(`  ... and ${added.length - 5} more`);
    return;
  }
  await Bun.write(TASKS, dumpYaml([...existing, ...added]));
  console.log(`Appended ${added.length} sourced tasks from ${config} to model--quality.task.yml (now ${existing.length + added.length}).`);
};

await main();