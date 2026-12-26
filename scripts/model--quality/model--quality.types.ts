/**
 * The quality tiers. `easy`, `medium` and `complex` are the three shipped tiers - three verified tasks each, chosen
 * from the tasks that have passed on the real server (see `content/results.md`). `long` and `sourced` are the other
 * shapes the runner and `scripts/tasks--import` understand; no task ships in them today, so `--group=long` and
 * `--group=sourced` report no match until a task is added.
 */
export type TaskGroup = "easy" | "medium" | "complex" | "long" | "sourced";

export type Task = {
  id: string;
  kind: "code" | "commit";
  group?: TaskGroup;
  prompt: string;
  tests?: string;
  pattern?: string;
  terms?: string[][];
  planted?: string[];
  /** Provenance for externally sourced tasks, e.g. "nuprl/MultiPL-E humaneval-ts". Hand-written tasks omit it. */
  source?: string;
  /** Symbol the tests reference. Sourced tasks derive it from the prompt's signature; hand-written tasks use the sandbox map. */
  symbol?: string;
};

export type QualityResult = {
  task: string;
  effort: string;
  status: "running" | "pass" | "fail" | "incomplete" | "error";
  pass: boolean | null;
  finish: string;
  completionTokens: number | null;
  promptTokens: number | null;
  seconds: number;
  repeatedLines: boolean;
  note: string;
  text: string;
  reasoning: string;
};

export type QualityReply = {
  text: string;
  reasoning: string;
  finish: string;
  completionTokens: number | null;
  promptTokens: number | null;
  seconds: number;
};

export type QualityApi = { base: string; key: string; model: string; strata: boolean };

export type QualityOptions = {
  efforts: string[];
  maxTokens: number;
  contextTokens: number;
  padded: boolean;
  temperature: number;
  seed: number;
  limit: number;
  depth: number;
  rep: string;
  group?: TaskGroup;
};

/**
 * What the command line gave us before the server's allocation is known. `contextTokens` is null when `--context` was
 * not passed; main resolves it to the largest target that fits the allocation the server reports.
 */
export type QualityInput = Omit<QualityOptions, "contextTokens"> & { contextTokens: number | null };

/** What the served model's chat template accepts; see model--quality.reasoning.ts. */
export type EffortPlan = {
  efforts: string[];
  sendEffort: boolean;
  /** True when the request must ask for thinking off through the template kwarg instead of an effort. */
  thinkingOff?: boolean;
  note: string;
};

export type QualityRun = {
  effortPlan: EffortPlan;
  api: QualityApi;
  host: string;
  context: number;
  /** True when the served engine exposes a tokenizer endpoint; otherwise prompt length is measured with probe completions. */
  tokenizer: boolean;
  options: QualityOptions;
  fixtures: Record<string, string>;
  prompts: Map<string, string>;
};

export type ComparisonRow = {
  model: string;
  switchExit: number | null;
  qualityExit: number | null;
  resultFile: string;
  passed: number;
  failed: number;
  incomplete: number;
  errors: number;
  seconds: number;
  completionTokens: number;
  inputMin: number | null;
  inputMax: number | null;
  note: string;
};

export type Comparison = {
  completedAt: string;
  allocation: number;
  promptTarget: number;
  effort: string;
  limit: number;
  sampling: { [K in keyof typeof import("./model--quality.constants").sampling]: number };
  maxTokens: number;
  filter: string | null;
  tasks: string[];
  rows: ComparisonRow[];
};
