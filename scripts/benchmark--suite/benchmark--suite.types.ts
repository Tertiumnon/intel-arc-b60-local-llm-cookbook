// Shapes for the benchmark suite runner. The plan is data (`benchmark--suite.matrix.yml`), everything here is checked before a single
// service is touched.

export type Measure = "speed" | "quality";

export type QualityOptions = { group?: string; limit?: number; maxTokens?: number };

/** One switch plus measure pair. `knobs` names come from scripts/engine--tune/engine--tune.knobs.ts. */
export type Entry = {
  name: string;
  preset: string;
  context: number;
  knobs: readonly string[];
  measure: readonly Measure[];
  iterations?: number;
  noReasoning?: boolean;
  quality?: QualityOptions;
  note?: string;
};

export type Matrix = { _comment?: string; entries: readonly Entry[] };

export type Knob = { knob: string; env: string; value: string };

/** What one entry actually did, or why it did not run. */
export type StepResult = {
  name: string;
  preset: string;
  context: number;
  knobs: readonly Record<"knob" | "value", string>[];
  status: "planned" | "done" | "failed" | "skipped";
  startedAt: string | null;
  finishedAt: string | null;
  speed: { decodeTokensPerSec: number; ttftMs: number; prefillTokensPerSec: number | null } | null;
  quality: { pass: number; fail: number; incomplete: number; error: number; tasks: number } | null;
  runs: readonly unknown[];
  error: string | null;
};

export type UpdatePhase = { phase: string; args: readonly string[]; exitCode: number; ok: boolean; output: string };

export type SuiteRun = {
  suite: string;
  startedAt: string;
  finishedAt: string | null;
  updates: UpdatePhase[];
  steps: StepResult[];
  /** Set when --resume carried finished configurations over from an earlier run's folder name. */
  resumedFrom?: string;
};