import ts from "typescript";

import { complexTierSize, defaultDepth, defaultEfforts, defaultMaxTokens, defaultRepeat, sampling } from "./model--quality.constants";
import type { QualityInput, QualityResult, Task } from "./model--quality.types";

export const parseOptions = (args: string[]): QualityInput => {
  const names = ["efforts", "max-tokens", "context", "depth", "rep", "group", "temperature", "limit", "seed"];
  const values = new Map<string, string>();
  for (const arg of args) {
    const match = /^--([a-z-]+)=(.+)$/.exec(arg);
    if (!match || !names.includes(match[1]) || values.has(match[1])) throw new Error(`Invalid quality option ${arg} - check --efforts, --group, --max-tokens, --context, --depth, --rep, --temperature, --seed, and --limit`);
    values.set(match[1], match[2]);
  }
  const efforts = values.has("efforts") ? values.get("efforts")!.split(",") : defaultEfforts;
  const maxTokens = values.has("max-tokens") ? Number(values.get("max-tokens")) : defaultMaxTokens;
  const contextTokens = values.has("context") ? Number(values.get("context")) : null;
  const depth = values.has("depth") ? Number(values.get("depth")) : defaultDepth;
  const rep = values.has("rep") ? values.get("rep")! : defaultRepeat;
  const group = values.get("group");
  const temperature = values.has("temperature") ? Number(values.get("temperature")) : sampling.temperature;
  const seed = values.has("seed") ? Number(values.get("seed")) : sampling.seed;
  // The default is the whole complex tier: `--limit` picks a prefix of it and the tier's size is its upper bound.
  const limit = values.has("limit") ? Number(values.get("limit")) : complexTierSize;
  if (!efforts.length || efforts.some((effort) => !["none", "low", "medium", "high", "xhigh"].includes(effort)) || new Set(efforts).size !== efforts.length) throw new Error("Invalid --efforts - choose distinct values from none, low, medium, high, xhigh");
  if (!Number.isInteger(maxTokens) || maxTokens < 1) throw new Error("Invalid --max-tokens - enter a positive integer");
  if (contextTokens !== null && (!Number.isInteger(contextTokens) || contextTokens < 1)) throw new Error("Invalid --context - enter a positive token count");
  if (!Number.isFinite(depth) || depth < 0 || depth > 1) throw new Error("Invalid --depth - enter a number from 0 to 1");
  if (!/^[A-Za-z0-9_-]+$/.test(rep)) throw new Error("Invalid --rep - use letters, digits, underscores, or hyphens");
  if (group !== undefined && group !== "easy" && group !== "medium" && group !== "complex" && group !== "long" && group !== "sourced") throw new Error("Invalid --group - choose easy, medium, complex, long, or sourced");
  if (!Number.isFinite(temperature) || temperature < 0 || temperature > 2) throw new Error("Invalid --temperature - choose 0 to 2");
  if (!Number.isSafeInteger(seed) || seed < 1) throw new Error("Invalid --seed - choose a positive integer");
  if (!Number.isInteger(limit) || limit < 1 || limit > complexTierSize || (values.has("limit") && group !== "complex")) throw new Error(`Invalid --limit - use 1 to ${complexTierSize} with --group=complex`);
  return { efforts, maxTokens, contextTokens, padded: values.has("context"), depth, rep, group, temperature, limit, seed };
};

export const extractCode = (text: string): string => {
  // The prompts ask for TypeScript now, so a ```typescript fence has to be recognised alongside the JavaScript ones.
  const blocks = [...text.matchAll(/```(?:typescript|ts|javascript|js|mjs)?[ \t]*\r?\n([\s\S]*?)```/gi)].map((match) => match[1]);
  // 2026-12-26: b-line's Muse fenced its own deliberation as extra blocks and joining every fence glued prose onto
  // the answer, so the sandbox died on a syntax error. Keep the blocks that parse as TypeScript: prose fences drop
  // out, and a multi-block code answer still joins.
  // The parser's own diagnostics are the gate: prose fences fail them in the hundreds, code fences pass whatever
  // their types say. transpileModule reports nothing for either, so it cannot separate them.
  const parses = (source: string): boolean =>
    ((ts.createSourceFile("block.ts", source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS) as unknown as {
      parseDiagnostics?: readonly ts.Diagnostic[];
    }).parseDiagnostics ?? []).length === 0;
  const parsable = blocks.filter(parses);
  return parsable.length ? parsable.join("\n") : text;
};

export const hasForbiddenEvaluation = (text: string): boolean => {
  // The answer is TypeScript now, so it is parsed as TypeScript: a type annotation must not shift the AST the walk
  // below reads.
  const source = ts.createSourceFile("answer.ts", text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const visit = (node: ts.Node): boolean => {
    if (ts.isIdentifier(node) && (node.text === "eval" || node.text === "Function")) return true;
    if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression) && ["eval", "Function"].includes(node.argumentExpression.text)) return true;
    return ts.forEachChild(node, visit) === true;
  };
  return visit(source);
};

export const checkCommit = (task: Task, text: string): boolean => {
  if (!task.pattern || !task.terms) throw new Error(`Missing commit checks for ${task.id} - update model--quality.task.yml`);
  // The prompt asks for the commit message and nothing else, but a model that wraps it in a code fence must not be
  // failed for the fence: 2026-12-16, `commit-rename` answered with a fenced Conventional Commit and the check read
  // the opening ``` as the subject. Strip the fence the way the code tasks do before taking the first line.
  const subject = extractCode(text).trim().split("\n")[0];
  return new RegExp(task.pattern).test(subject) && task.terms.every((alternatives) => alternatives.some((term) => text.toLowerCase().includes(term)));
};

/**
 * Does the answer repeat itself? Only lines of at least 40 characters count: `} else {`, `return this;` and a
 * closing code fence are ordinary in generated code, and counting them flagged two correct answers of the December 15
 * arcis run as looping. Eight occurrences of one long line is a stuck generation, not a style.
 */
export const looping = (text: string): boolean => {
  const counts = new Map<string, number>();
  for (const line of text.split("\n").map((value) => value.trim()).filter((value) => value.length >= 40)) {
    counts.set(line, (counts.get(line) ?? 0) + 1);
    if (counts.get(line) === 8) return true;
  }
  return false;
};

// The per-effort summary line at the end of a run: counts plus the total generation time, so a run can be read
// without adding the per-task `secs=` lines by hand. `seconds` is already rounded to one decimal per task.
export const effortSummary = (effort: string, rows: Array<Pick<QualityResult, "status" | "seconds">>): string => {
  const count = (status: QualityResult["status"]): number => rows.filter((row) => row.status === status).length;
  const total = Math.round(rows.reduce((sum, row) => sum + row.seconds, 0) * 10) / 10;
  return `${effort}: ${count("pass")} pass, ${count("fail")} fail, ${count("incomplete")} incomplete, ${count("error")} error, total=${total} secs`;
};

export const orderTasks = (tasks: Task[]): Task[] => {
  // Easiest first and sourced tasks last: they come from an external benchmark and must not change the ordering of
  // the hand-written tiers.
  const order = { easy: 0, medium: 1, complex: 2, long: 3, sourced: 4 };
  return [...tasks].sort((left, right) => order[left.group ?? "easy"] - order[right.group ?? "easy"]);
};

const fillerFor = (length: number): string => {
  let filler = "";
  for (let index = 0; filler.length < length; index++) {
    filler += `// util/helper${index}.js\nexport function scale${index}(x, n) {\n  return (x * ${(index % 97) + 3} + n) % ${(index % 13) + 5};\n}\n\n`;
  }
  return filler;
};

export const longPrompt = async (options: {
  task: Task;
  planted: string;
  target: number;
  depth: number;
  count: (text: string) => Promise<number>;
  /**
   * Engines without a tokenizer endpoint (arcis, xe-serve) have no cheap way to count a candidate prompt, so the
   * binary search over character sizes is replaced by one small probe that gives the engine's tokens-per-character
   * rate and at most three large probes that walk the estimate onto the target. `count` is still sent for the exact
   * path, and both paths return the engine's own number for the prompt it settled on.
   */
  measure?: (text: string) => Promise<number>;
}): Promise<{ prompt: string; tokens: number }> => {
  const { task, planted, target, depth } = options;
  const build = (size: number): string => {
    const filler = fillerFor(size);
    const split = Math.floor(size * depth);
    return `Code base:\n\n${filler.slice(0, split)}\n${planted}\n${filler.slice(split, size)}\n\nTask:\n${task.prompt}`;
  };
  if (options.measure) {
    const measure = options.measure;
    const sample = build(600);
    const rate = (await measure(sample)) / sample.length;
    // The filler's density rises with length, so the small-sample rate understates it: a probe sized straight from it
    // can be larger than the server's context, which the engine answers with a 400 rather than a count, so the loop
    // never gets to correct. Start at half the estimate and grow, so the first probe fits, and shrink on a refusal.
    // The correction is proportional and approaches the target from above, so it needs several passes to land under it.
    let size = Math.max(0, Math.floor((target / rate) * 0.5));
    let best: { prompt: string; tokens: number } | null = null;
    for (let attempt = 0; attempt < 6; attempt++) {
      const candidate = build(size);
      let tokens: number;
      try {
        tokens = await measure(candidate);
      } catch (error) {
        if (!/HTTP 400/.test(String(error))) throw error;
        size = Math.max(0, Math.floor(size * 0.7));
        continue;
      }
      if (tokens > target) { size = Math.max(0, Math.floor(size * (target / tokens))); continue; }
      best = { prompt: candidate, tokens };
      if (tokens >= target * 0.95) break;
      size = Math.min(Math.floor(size * (target / tokens)), Math.floor(size * 1.5));
    }
    if (!best) throw new Error(`The ${task.id} prompt could not be measured under ${target} tokens - the engine's count did not settle; raise --context or check the server`);
    return best;
  }
  const count = options.count;
  const filler = fillerFor(target * 8);
  let low = 0;
  let high = filler.length;
  let prompt = "";
  let tokens = 0;
  while (low <= high) {
    const size = Math.floor((low + high) / 2);
    const split = Math.floor(size * depth);
    const candidate = `Code base:\n\n${filler.slice(0, split)}\n${planted}\n${filler.slice(split, size)}\n\nTask:\n${task.prompt}`;
    const actual = await count(candidate);
    if (actual <= target) {
      prompt = candidate;
      tokens = actual;
      low = size + 1;
    } else high = size - 1;
  }
  if (!prompt) throw new Error(`The ${task.id} fixture exceeds ${target} tokens - increase --context`);
  return { prompt, tokens };
};
