import { afterEach, expect, spyOn, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { gunzipSync } from "node:zlib";

import { loadYaml } from "../yaml/yaml";
import { ask, countTokens, hasTokenEndpoint, measurePrompt } from "./model--quality.api";
import { complexTierSize, sampling, samplingFor, defaultMaxTokens, defaultContextFor, contextHeadroom, sandboxImage } from "./model--quality.constants";
import { reasoningSupportFor, resolveEfforts } from "./model--quality.reasoning";
import { sandboxRemoteCommand, verifier, handWrittenSymbols } from "./model--quality.sandbox";
import { updateComparisonPage } from "./model--quality.report";
import type { Comparison, ComparisonRow } from "./model--quality.types";
import type { Task } from "./model--quality.types";
import { checkCommit, effortSummary, extractCode, hasForbiddenEvaluation, longPrompt, looping, orderTasks, parseOptions } from "./model--quality.utils";

const originalFetch = globalThis.fetch;
const fetchReply = (response: Response): typeof fetch => Object.assign(async (): Promise<Response> => response, { preconnect: originalFetch.preconnect });
afterEach(() => { globalThis.fetch = originalFetch; });

test("invalid or repeated options fail before a run", () => {
  expect(() => parseOptions(["--group=typo"])).toThrow("Invalid --group");
  // The tiers were renamed: `basic` is not a group any more, and the error has to name the ones that are.
  expect(() => parseOptions(["--group=basic"])).toThrow("choose easy, medium, complex, long, or sourced");
  expect(() => parseOptions(["--context=NaN"])).toThrow("Invalid --context");
  expect(() => parseOptions(["--depth=2"])).toThrow("Invalid --depth");
  expect(() => parseOptions(["--efforts=low", "--efforts=high"])).toThrow("Invalid quality option");
  expect(() => parseOptions(["--group=complex", `--limit=${complexTierSize + 1}`])).toThrow("Invalid --limit");
  expect(parseOptions([]).efforts).toEqual(["high"]);
  expect(parseOptions([]).maxTokens).toBe(defaultMaxTokens);
});

test("the shipped suite is three easy, three medium and four complex tasks", async () => {
  // The suite is the verified set only: every task in it has passed on the real server (see content/results.md), and
  // the imported benchmark tasks are not part of it. `tasks:import` widens the file on purpose, and this test is what
  // makes that a review step instead of a silent change. It is also what keeps `complexTierSize` - the bound `--limit`
  // and the complex comparison default are checked against - honest. `complex-sudoku` is the one addition not yet
  // run on the server: its checks pass against a reference solver locally, and a real run is still owed.
  const tasks = await loadYaml<Task[]>("profiles/model--quality.task.yml");
  const tiers = new Map<string, string[]>();
  for (const task of tasks) tiers.set(task.group ?? "easy", [...tiers.get(task.group ?? "easy") ?? [], task.id]);
  expect([...tiers.keys()].sort()).toEqual(["complex", "easy", "medium"]);
  expect(tasks.length).toBe(10);
  expect(tiers.get("easy")!.length).toBe(3);
  expect(tiers.get("medium")!.length).toBe(3);
  expect(tiers.get("complex")!.length).toBe(complexTierSize);
  // Every code task has to reach the sandbox with a symbol, or the run fails on "Missing checker" after a model has
  // already answered it.
  for (const task of tasks.filter((entry) => entry.kind === "code")) {
    expect(handWrittenSymbols[task.id] ?? task.symbol).toBeTruthy();
    expect(task.tests).toBeTruthy();
  }
  // The commit task is the one non-code task; it is checked by its pattern and terms instead.
  expect(tasks.filter((task) => task.kind === "commit").map((task) => task.id)).toEqual(["commit-login"]);
});

test("the effort summary counts statuses and totals the generation time", () => {
  expect(effortSummary("low", [
    { status: "pass", seconds: 12.3 },
    { status: "pass", seconds: 4.6 },
    { status: "fail", seconds: 1 },
    { status: "incomplete", seconds: 0 },
    { status: "error", seconds: 2.25 },
  ])).toBe("low: 2 pass, 1 fail, 1 incomplete, 1 error, total=20.2 secs");
  expect(effortSummary("medium", [])).toBe("medium: 0 pass, 0 fail, 0 incomplete, 0 error, total=0 secs");
});

test("easy tasks run before medium and complex ones", () => {
  const tasks: Task[] = [
    { id: "complex", kind: "code", group: "complex", prompt: "" },
    { id: "medium", kind: "code", group: "medium", prompt: "" },
    { id: "easy", kind: "code", prompt: "" },
  ];
  expect(orderTasks(tasks).map((task) => task.id)).toEqual(["easy", "medium", "complex"]);
});

test("code extraction retains helpers in multiple JavaScript blocks", () => {
  expect(extractCode("Helper:\n```js\nconst a = 1;\n```\n```javascript\nfunction f() {}\n```")).toBe("const a = 1;\n\nfunction f() {}\n");
});

test("code extraction recognises the TypeScript fence the prompts now ask for", () => {
  expect(extractCode("```typescript\nconst a: number = 1;\n```")).toBe("const a: number = 1;\n");
  // 2026-12-26: a fence around prose deliberation must not join onto the answer (b-line's Muse fenced its
  // thinking); only blocks that parse as TypeScript survive.
  expect(extractCode("```typescript\nfunction f(): void {}\n```\n```markdown\nDeliberation prose, not code.\n```")).toBe("function f(): void {}\n");
  expect(extractCode("```ts\nconst a = 1;\n```")).toBe("const a = 1;\n");
  // A bare fence stays extractable, so an answer that forgets the language tag is not failed on the fence.
  expect(extractCode("```\nconst a = 1;\n```")).toBe("const a = 1;\n");
});

test("the sandbox runs Bun and imports the TypeScript answer directly", () => {
  // The suite used to transpile on the client because the sandbox was a Node image. It runs Bun now, so the answer
  // and the fixtures are written as .ts and imported as they are.
  expect(sandboxImage).toMatch(/^oven\/bun@sha256:[0-9a-f]{64}$/);
  expect(verifier).toContain('write("./answer.ts", p.code +');
  expect(verifier).not.toContain("transpileModule");
});

test("expression checks reject dynamic evaluation without rejecting strings", () => {
  expect(hasForbiddenEvaluation("function evaluate(x) { return eval(x); }")).toBe(true);
  expect(hasForbiddenEvaluation("function evaluate(x) { return globalThis['Function'](x); }")).toBe(true);
  expect(hasForbiddenEvaluation("function evaluate(x) { return 'eval' + x; }")).toBe(false);
});

test("repetition is flagged for a stuck generation, not for repetitive code", () => {
  const stuck = Array.from({ length: 8 }, () => "The function returns the discount amount for the given subtotal and vip flag.").join("\n");
  expect(looping(stuck)).toBe(true);
  const code = Array.from({ length: 9 }, () => "} else {").join("\n");
  expect(looping(code)).toBe(false);
  expect(looping("if (this.#isExpired(node)) {\nreturn this;\n```js\n")).toBe(false);
});

test("the default output cap clears the largest recorded answer and the default target fills the allocation", () => {
  // The cap has to be above the 9,714 tokens complex-ttl-cache needed on December 15. The default prompt target is not
  // a fixed figure: it is whatever fills the allocation the server reports, so a padded run uses the whole rung.
  expect(defaultMaxTokens).toBeGreaterThan(9714);
  expect(parseOptions([]).maxTokens).toBe(defaultMaxTokens);
  expect(parseOptions([]).contextTokens).toBeNull();
  // The smallest server the runner accepts is 49,152 tokens, so the default target has to fit there too.
  expect(defaultContextFor(49152, defaultMaxTokens) + defaultMaxTokens + contextHeadroom).toBeLessThanOrEqual(49152);
  expect(defaultContextFor(131072, defaultMaxTokens)).toBe(114432);
});

test("commit check requires both changes and allows conventional custom types", async () => {
  const tasks = await loadYaml<Task[]>("profiles/model--quality.task.yml");
  const task = tasks.find((entry) => entry.id === "commit-login");
  if (!task) throw new Error("Missing commit-login task");
  expect(checkCommit(task, "feat: x")).toBe(false);
  expect(checkCommit(task, "security(login): validate login and fix README typo")).toBe(true);
});

test("long prompts are measured against the requested token budget", async () => {
  const task: Task = { id: "long", kind: "code", group: "long", prompt: "Find current rules" };
  const output = await longPrompt({ task, planted: "CURRENT_RULES", target: 500, depth: 0.4, count: async (value) => value.length });
  expect(output.tokens).toBe(500);
  expect(output.prompt).toContain("CURRENT_RULES");
  expect(output.prompt).toEndWith("Find current rules");
});

test("an engine without a tokenizer endpoint is asked for its own prompt length", async () => {
  // arcis and xe-serve answer no /tokenize, so the padding is walked onto the target with one-token completions.
  // The fake tokenizer counts characters and adds a fixed chat-template overhead, which is what makes the first
  // estimate wrong and the scaling necessary.
  const task: Task = { id: "long", kind: "code", group: "long", prompt: "Find current rules" };
  const counted: string[] = [];
  const measure = async (text: string): Promise<number> => { counted.push(text); return Math.ceil(text.length / 4) + 12; };
  const output = await longPrompt({ task, planted: "CURRENT_RULES", target: 2000, depth: 0.4, count: async () => { throw new Error("no tokenizer endpoint"); }, measure });
  expect(output.tokens).toBeLessThanOrEqual(2000);
  expect(output.tokens).toBeGreaterThanOrEqual(1900);
  expect(counted.length).toBeLessThanOrEqual(4);
  expect(counted[0]!.length).toBeLessThan(1000);
  expect(output.prompt).toEndWith("Find current rules");
  expect(output.prompt).toContain("CURRENT_RULES");
});

test("the padding estimate keeps correcting until a candidate fits", async () => {
  // Three passes used to give up: on 2026-12-15 a 30,000-token target reached 30,001 on the third pass and the run
  // reported "increase --context" for a target it had essentially reached. The correction is proportional, so it
  // approaches the target from above and needs more than three passes when the first estimate is far off.
  const task: Task = { id: "long", kind: "code", group: "long", prompt: "Find current rules" };
  let calls = 0;
  const measure = async (): Promise<number> => {
    calls += 1;
    if (calls === 1) return 500; // the sample, which only sets the rate
    return calls < 5 ? 30001 : 29990;
  };
  const output = await longPrompt({ task, planted: "CURRENT_RULES", target: 30000, depth: 0.4, count: async () => { throw new Error("no tokenizer endpoint"); }, measure });
  expect(output.tokens).toBeLessThanOrEqual(30000);
  expect(output.tokens).toBeGreaterThanOrEqual(28500);
  expect(calls).toBe(5);
  expect(output.prompt).toEndWith("Find current rules");
});

test("a missing tokenizer endpoint is told apart from a broken server", async () => {
  const api = { base: "http://example.test/v1", key: "local", model: "test", strata: false };
  const fetch = spyOn(globalThis, "fetch").mockImplementation(fetchReply(new Response("nope", { status: 404 })));
  expect(await hasTokenEndpoint(api)).toBe(false);
  fetch.mockImplementation(fetchReply(new Response("boom", { status: 500 })));
  await expect(hasTokenEndpoint(api)).rejects.toThrow("Token endpoint failed (HTTP 500)");
  fetch.mockImplementation(fetchReply(Response.json({ tokens: [1] })));
  expect(await hasTokenEndpoint(api)).toBe(true);
});

test("a probe completion reports the prompt length the engine used", async () => {
  let request: Record<string, unknown> = {};
  spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (_url: string | URL | Request, options?: RequestInit): Promise<Response> => {
    request = JSON.parse(String(options?.body)) as Record<string, unknown>;
    return Response.json({ usage: { prompt_tokens: 30001, completion_tokens: 1 } });
  }, { preconnect: originalFetch.preconnect }) as typeof fetch);
  expect(await measurePrompt({ base: "http://example.test/v1", key: "local", model: "test", strata: false }, "prompt")).toBe(30001);
  expect(request.max_tokens).toBe(1);
  expect(request.stream).toBe(false);
  expect(request.reasoning_effort).toBeUndefined();
  const missing = spyOn(globalThis, "fetch").mockImplementation(fetchReply(Response.json({ choices: [] })));
  await expect(measurePrompt({ base: "http://example.test/v1", key: "local", model: "test", strata: false }, "prompt")).rejects.toThrow("reports no usage.prompt_tokens");
  missing.mockImplementation(fetchReply(new Response("boom", { status: 500 })));
  await expect(measurePrompt({ base: "http://example.test/v1", key: "local", model: "test", strata: false }, "prompt")).rejects.toThrow("Prompt measurement failed (HTTP 500)");
});

test("HTTP errors are reported as request errors instead of model answers", async () => {
  spyOn(globalThis, "fetch").mockImplementation(fetchReply(new Response("error", { status: 500 })));
  const api = { base: "http://example.test/v1", key: "local", model: "test", strata: false };
  await expect(ask({ api, prompt: "test", effort: "low", maxTokens: 10 })).rejects.toThrow("HTTP 500");
});

test("token counting uses the backend's tokenizer result", async () => {
  const fetch = spyOn(globalThis, "fetch").mockImplementation(fetchReply(Response.json({ tokens: [1, 2, 3] })));
  expect(await countTokens({ base: "http://example.test/v1", key: "local", model: "test", strata: false }, "test")).toBe(3);
  fetch.mockImplementation(fetchReply(Response.json({ input_tokens: 4 })));
  expect(await countTokens({ base: "http://example.test/v1", key: "local", model: "test", strata: true }, "test")).toBe(4);
});

test("sampling parameters are sent explicitly to the model", async () => {
  let request: Record<string, unknown> = {};
  spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (_url: string | URL | Request, options?: RequestInit): Promise<Response> => {
    request = JSON.parse(String(options?.body)) as Record<string, unknown>;
    return new Response('data: {"choices":[{"finish_reason":"stop","delta":{"content":"ok"}}],"usage":{"completion_tokens":1,"prompt_tokens":2}}\n\ndata: [DONE]\n\n');
  }, { preconnect: originalFetch.preconnect }) as typeof fetch);
  const api = { base: "http://example.test/v1", key: "local", model: "test", strata: false };
  await ask({ api, prompt: "test", effort: "low", maxTokens: 8192, temperature: 0.6 });
  expect(request.temperature).toBe(0.6);
  expect(request.top_p).toBe(0.95);
  expect(request.top_k).toBe(20);
  expect(request.presence_penalty).toBe(0);
  expect(request.frequency_penalty).toBe(0);
  expect(request.seed).toBe(42);
  expect(request.reasoning_effort).toBe("low");
});

test("samplingFor takes the upstream generation_config values for muse-glimmer and the baseline elsewhere", () => {
  const glimmer = samplingFor("muse-glimmer");
  expect(glimmer.temperature).toBe(1);
  expect(glimmer.top_k).toBe(64);
  expect(glimmer.top_p).toBe(0.95);
  expect(samplingFor("some-other-model")).toEqual(sampling);
});

test("a null effort leaves reasoning_effort out of the request", async () => {
  let request: Record<string, unknown> = {};
  spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (_url: string | URL | Request, options?: RequestInit): Promise<Response> => {
    request = JSON.parse(String(options?.body)) as Record<string, unknown>;
    return new Response('data: {"choices":[{"finish_reason":"stop","delta":{"content":"ok"}}],"usage":{"completion_tokens":1,"prompt_tokens":2}}\n\ndata: [DONE]\n\n');
  }, { preconnect: originalFetch.preconnect }) as typeof fetch);
  const reply = await ask({ api: { base: "http://example.test/v1", key: "local", model: "test", strata: false }, prompt: "test", effort: null, maxTokens: 8192 });
  expect(Object.hasOwn(request, "reasoning_effort")).toBe(false);
  expect(reply.text).toBe("ok");
});

test("only levels the chat template is known to accept are requested", () => {
  // Terse Coder has verified low and medium; Qwen4 on Xenithium has verified none/low/high/xhigh - medium is
  // the high instruction there, so it is not a listed level.
  const terse = resolveEfforts(["low", "medium", "high"], "mradermacher/Signal-3.8-27B-Terse-Coder-i1-GGUF/Signal-3.8-27B-Terse-Coder.i1-Q4_K_M.gguf");
  // The default `high` on a template verified only up to medium falls back to medium instead of erroring.
  const highDefault = resolveEfforts(["high"], "mradermacher/Signal-3.8-27B-Terse-Coder-i1-GGUF/Signal-3.8-27B-Terse-Coder.i1-Q4_K_M.gguf");
  expect(highDefault.efforts).toEqual(["medium"]);
  expect(highDefault.sendEffort).toBe(true);
  expect(highDefault.note).toContain("running at medium instead");
  // And `high` on a model that accepts it stays high.
  expect(resolveEfforts(["high"], "muse-glimmer").efforts).toEqual(["high"]);
  expect(terse.efforts).toEqual(["low", "medium"]);
  expect(terse.sendEffort).toBe(true);
  expect(terse.note).toContain("skipped high");
  const qwen4 = resolveEfforts(["low", "medium"], "qwen4-35b-a3b-ud-q4_k_xl");
  expect(qwen4.efforts).toEqual(["low"]);
  expect(qwen4.sendEffort).toBe(true);
  expect(qwen4.note).toContain("skipped medium");
  // The default high on Xenithium's Qwen4 is verified and stays high; a medium-only request falls back to the
  // highest listed level instead of sending the alias.
  const qwen4High = resolveEfforts(["high"], "qwen4-35b-a3b");
  expect(qwen4High.efforts).toEqual(["high"]);
  expect(qwen4High.sendEffort).toBe(true);
  expect(qwen4High.note).toBe("");
  // Nothing in the table for an unfamiliar model: same treatment, and the note says what to do about it.
  expect(resolveEfforts(["medium"], "some-untried-model").sendEffort).toBe(false);
  // Muse Glimmer has verified upstream levels (low/medium/high/xhigh); the default run asks for low then medium.
  const glimmer = resolveEfforts(["low", "medium"], "muse-glimmer");
  expect(glimmer.efforts).toEqual(["low", "medium"]);
  expect(glimmer.sendEffort).toBe(true);
  expect(reasoningSupportFor("muse-glimmer").efforts).toEqual(["low", "medium", "high", "xhigh"]);
  expect(reasoningSupportFor("ISTA-DASLab/Qwen3.8-Flash-Next-GSQ-RCO-Coder-GGUF").source).toContain("model cards");
  // A specific quant wins over its family when both have an entry.
  expect(reasoningSupportFor("Signal-3.8-27B-Terse-Coder").efforts).toEqual(["low", "medium"]);
});

test("comparison rejects unsupported allocations and task counts before switching models", async () => {
  const refusals: Array<[string[], string]> = [
    [["--allocation=32768"], "Choose --allocation="],
    [["--allocation=65536", "--limit=6"], "Invalid effort, limit or temperature"],
  ];
  for (const [args, expected] of refusals) {
    const child = Bun.spawn([process.execPath, "scripts/model--quality/model--quality.compare.ts", ...args], { stdout: "pipe", stderr: "pipe" });
    const [status, error] = await Promise.all([child.exited, new Response(child.stderr).text()]);
    expect(status).toBe(1);
    expect(error).toContain(expected);
  }
});

const comparisonRow = (model: string, passed: number): ComparisonRow => ({
  model, switchExit: 0, qualityExit: 0, resultFile: "", passed, failed: 2 - passed,
  incomplete: 0, errors: 0, seconds: 12, completionTokens: 100, inputMin: 49001, inputMax: 49002, note: "",
});

const comparison: Comparison = {
  completedAt: "2026-11-27T12:00:00Z", allocation: 65536, promptTarget: 49152, effort: "low",
  limit: 2, sampling, maxTokens: 8192, filter: null, tasks: ["cache", "parser"], rows: [],
};
const comparisonPage = "Before\n<!-- quality-comparison:start -->\nOld results\n<!-- quality-comparison:end -->\nAfter";

test("published comparison preserves surrounding content and shows tied winners", () => {
  const rows = [comparisonRow("model A", 2), comparisonRow("model B", 2), comparisonRow("model C", 1)];
  const page = updateComparisonPage(comparisonPage, { ...comparison, rows });
  expect(page).toContain("Before\n<!-- quality-comparison:start -->");
  expect(page).toEndWith("<!-- quality-comparison:end -->\nAfter");
  expect(page).not.toContain("Old results");
  expect(page).toContain("Best completed results (tie): **model A; model B**, 2/2 checks passed.");
  expect(page).toContain("49001–49002");
  expect(updateComparisonPage(page, { ...comparison, rows })).toBe(page);
});

test("incomplete models cannot win and a filtered run is clearly identified", () => {
  const incomplete = { ...comparisonRow("unfinished", 2), qualityExit: 1, incomplete: 1 };
  const page = updateComparisonPage(comparisonPage, { ...comparison, filter: "subset", rows: [incomplete, comparisonRow("complete", 1)] });
  expect(page).toContain("Best completed result: **complete**, 1/2 checks passed.");
  expect(page).toContain("Model filter: subset");
  expect(page).toContain("| unfinished | Incomplete/error |");
});

test("comparison without a passing complete model has no winner", () => {
  const page = updateComparisonPage(comparisonPage, { ...comparison, rows: [comparisonRow("model", 0)] });
  expect(page).toContain("No winner: no fully evaluated model passed a check.");
  expect(() => updateComparisonPage("no markers", comparison)).toThrow("restore the markers");
  expect(() => updateComparisonPage(comparisonPage + comparisonPage, comparison)).toThrow("duplicated");
});

test("the results page contains a replaceable comparison section", async () => {
  const page = await Bun.file("content/results.md").text();
  const updated = updateComparisonPage(page, comparison);
  expect(updated).toContain("## Historical complex sweep coverage");
  expect(updated).toContain("No winner: no fully evaluated model passed a check.");
});

test("the checks and the answer share one realm so prototype comparisons mean something", async () => {
  // 2026-12-15: the answer was evaluated in one vm context and the checks in another. An answer that asked
  // "is this a plain object?" compared against its own realm's Object.prototype and got false for every object the
  // checks built, so a correct deepClone was recorded as failing "Error: shared". The verifier runs locally: the
  // same text goes to the server, so no docker and no GPU are needed for this check.
  const work = mkdtempSync(path.join(tmpdir(), "quality-realm-"));
  try {
    const payload = {
      code: "function deepClone(value: any): any { if (value === null || typeof value !== 'object') return value; if (Object.getPrototypeOf(value) !== Object.prototype) return value; const copy: Record<string, any> = {}; for (const key of Object.keys(value)) copy[key] = deepClone(value[key]); return copy; }",
      tests: "const source = { a: { b: 1 } }; const copy = deepClone(source); if (copy.a === source.a || copy.a.b !== 1) throw new Error('shared');",
      symbol: "deepClone", fixtures: {}, token: "realm", workdir: work,
    };
    const child = Bun.spawn(["bun", "-e", verifier], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
    const [output, status] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (status !== 0) throw new Error(`The verifier did not run locally: ${(await new Response(child.stderr).text()).trim()}`);
    expect(JSON.parse(output) as { token: string; pass: boolean; note: string }).toEqual({ token: "realm", pass: true, note: "" });
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("an answer that writes to stdout does not corrupt the verdict", async () => {
  // Inside the old vm the answer had no process, so it could not touch the pipe. In this process it can, and a stray
  // write would land in the verdict and break the JSON the client parses.
  const work = mkdtempSync(path.join(tmpdir(), "quality-stdout-"));
  try {
    const payload = {
      code: "process.stdout.write('noise to the pipe');\nprocess.stderr.write('more noise');\nexport function sortUnique(values: number[]): number[] { return [...new Set(values)].sort((a, b) => a - b); }",
      tests: "if(JSON.stringify(sortUnique([3, 1, 3])) !== '[1,3]') throw new Error('sort');",
      symbol: "sortUnique", fixtures: {}, token: "noisy", workdir: work,
    };
    const child = Bun.spawn(["bun", "-e", verifier], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
    const [output, status] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (status !== 0) throw new Error("The verifier did not run locally");
    expect(output).toBe(JSON.stringify({ token: "noisy", pass: true, note: "" }));
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("a specifier outside the fixture list is refused before the import runs", async () => {
  // The fixture gate is what keeps the answer from importing something it was not given, so it has to answer before
  // the module resolver does, with the list of what was offered.
  const work = mkdtempSync(path.join(tmpdir(), "quality-import-"));
  try {
    const payload = {
      code: "import leftPad from 'left-pad';\nexport function sortUnique(values: number[]): number[] { return values; }",
      tests: "if(typeof sortUnique !== 'function') throw new Error('missing');",
      symbol: "sortUnique", fixtures: { "./shipping/table.ts": "export const TABLE = {};" }, token: "import", workdir: work,
    };
    const child = Bun.spawn(["bun", "-e", verifier], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
    child.stdin.write(JSON.stringify(payload));
    child.stdin.end();
    const [output, status] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (status !== 0) throw new Error("The verifier did not run locally");
    const verdict = JSON.parse(output) as { token: string; pass: boolean; note: string };
    expect(verdict.pass).toBe(false);
    expect(verdict.note).toContain("Unsupported import: left-pad");
    expect(verdict.note).toContain("./shipping/table.ts");
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test("the sandbox script reaches the server without a shell rewriting it", () => {
  // 2026-12-15: the verifier was inlined into `python3 -c '<script>'` with every quote escaped as '\'' , and Bun on
  // Windows collapsed a backslash level, so the verifier's \n escapes arrived as real newlines and every quality run
  // died with "Sandbox failed; install the pinned quality image". Only characters a shell and the Windows command
  // line cannot touch may appear in the command.
  const script = String.raw`const s = 'a\nb'; sys.stderr.write('quote \' and a \\ backslash');`;
  const command = sandboxRemoteCommand(script);
  expect(command).toMatch(/^python3 -c 'import base64,gzip;exec\(gzip\.decompress\(base64\.b64decode\("([A-Za-z0-9+/=]+)"\)\)\)'$/);
  const encoded = /b64decode\("([A-Za-z0-9+/=]+)"\)/.exec(command)![1]!;
  expect(gunzipSync(Buffer.from(encoded, "base64")).toString("utf8")).toBe(script);
});

test("the transport stays under the size a remote shell will accept", () => {
  // 2026-12-15: a command above roughly 8 KB arrives truncated, and the remote zsh reports "unmatched '" instead of
  // running anything. The verifier plus its transport sat just over that line, so the script is gzipped first.
  const script = "// " + "padding ".repeat(2000) + "\nprint('x')\n";
  const command = sandboxRemoteCommand(script);
  expect(command.length).toBeLessThan(4000);
  expect(gunzipSync(Buffer.from(/b64decode\("([A-Za-z0-9+/=]+)"\)/.exec(command)![1]!, "base64")).toString("utf8")).toBe(script);
});

test("b-line's muse runs once at a thinking-off shape, xenithium's muse keeps its effort levels", () => {
  // 2026-12-26: the first quality run against the b-line switch sent no effort (the id was undeclared) and every
  // task saw an empty content because the fork's think block never closed; the table now routes b-line's id to the
  // kwarg shape while the longer-match rule keeps Xenithium's muse-glimmer id on its effort levels.
  expect(reasoningSupportFor("muse").thinkingOff).toBe(true);
  const bline = resolveEfforts(["low", "medium"], "muse");
  expect(bline.efforts).toEqual(["unspecified"]);
  expect(bline.sendEffort).toBe(false);
  expect(bline.thinkingOff).toBe(true);
  const xenithium = resolveEfforts(["low"], "muse-glimmer");
  expect(xenithium.efforts).toEqual(["low"]);
  expect(xenithium.sendEffort).toBe(true);
  expect(xenithium.thinkingOff).toBeUndefined();
});
