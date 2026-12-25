// Configuration and request shaping for the speed test, split out of model--test.ts so the choices are testable
// without a server. The rule this module exists to keep: the harness names a sampling field only when the run
// names one. An unset SPEED_TEST_TEMPERATURE leaves the field out of the request, so the server applies its own
// defaults - which the switch sets from the model profile's recommended sampling (profiles/llama/*.yml). A
// client-side constant would silently override the profile on every run.

/**
 * The rung the cookbook documents for benchmark runs (the AGENTS.md ladder: 32,768 and 65,536 are diagnostics
 * for finding where a model stops loading; 131,072 is the documented allocation). The speed test reports the
 * live allocation either way; below the rung it says so, because a small allocation passing silently as "the
 * number" is exactly the drift this change exists to end.
 */
export const benchmarkRung = 131072;

export interface Config {
  baseUrl: string;
  model: string;
  apiKey: string;
  iterations: number;
  maxTokens: number;
  /** null = omit the field and let the server's own default apply (see the header of this module). */
  temperature: number | null;
  prompt: string;
  timeoutMs: number;
  listOnly: boolean;
  noWarmup: boolean;
  noReasoning: boolean;
}

function env(name: string): string {
  const v = Bun.env[name];
  if (v === undefined || v === "") {
    throw new Error(`${name} is not set — add it to the repo-root .env (see .env.example)`);
  }
  return v;
}

function envNum(name: string, fallback: number): number {
  const n = Number(Bun.env[name] || fallback);
  if (!Number.isFinite(n)) throw new Error(`${name} must be a number, got "${Bun.env[name]}"`);
  return n;
}

export function resolveConfig(argv: string[]): Config {
  // Separate flags (start with "-") from the optional positional model name.
  const [modelArg] = argv.filter((a) => !a.startsWith("-"));
  const rawTemperature = Bun.env.SPEED_TEST_TEMPERATURE?.trim() ?? "";
  let temperature: number | null = null;
  if (rawTemperature !== "") {
    temperature = Number(rawTemperature);
    if (!Number.isFinite(temperature)) throw new Error(`SPEED_TEST_TEMPERATURE must be a number, got "${rawTemperature}"`);
  }
  return {
    baseUrl: env("AI_API_URL").replace(/\/+$/, ""),
    model: modelArg ?? Bun.env.SPEED_TEST_MODEL ?? "",
    apiKey: env("AI_API_KEY"),
    iterations: Math.max(1, Math.round(envNum("SPEED_TEST_ITERATIONS", 3))),
    maxTokens: Math.max(1, Math.round(envNum("SPEED_TEST_MAX_TOKENS", 256))),
    temperature,
    prompt: Bun.env.SPEED_TEST_PROMPT || "Write a concise JavaScript function that sorts unique numbers.",
    timeoutMs: envNum("SPEED_TEST_TIMEOUT_MS", 120000),
    listOnly: argv.includes("--list"),
    noWarmup: argv.includes("--no-warmup"),
    noReasoning: argv.includes("--no-reasoning"),
  };
}

/** The request body for one completion. Sampling fields appear only when the run names them. */
export function completionBody(cfg: Config): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: cfg.model,
    messages: [{ role: "user", content: cfg.prompt }],
    max_tokens: cfg.maxTokens,
    stream: true,
    // Ask for exact token counts in the final chunk (OVMS supports this).
    stream_options: { include_usage: true },
  };
  if (cfg.temperature !== null) body.temperature = cfg.temperature;
  // Reasoning models (e.g. Qwen3) stream their thinking in `reasoning_content`.
  // Ask the server to skip it when --no-reasoning is set.
  if (cfg.noReasoning) body.reasoning = { effort: "none" };
  return body;
}

/**
 * The context the server loaded, from the `/models` entry: llama.cpp and Strata report `meta.n_ctx`, Xenithium
 * reports `max_model_len` - the same two fields the quality harness reads. OVMS reports neither; the result is
 * null and the report says "unknown" rather than guessing.
 */
export function serverContextOf(data: { data?: Array<{ id?: string; meta?: { n_ctx?: number }; max_model_len?: number }> }): number | null {
  const entry = data.data?.[0];
  if (!entry) return null;
  const context = entry.meta?.n_ctx ?? entry.max_model_len;
  return typeof context === "number" && Number.isInteger(context) && context > 0 ? context : null;
}

/** One line for the header and the saved run: the allocation, and a warning when it is not the documented rung. */
export function contextLine(context: number | null): string {
  if (context === null) return "unknown (the engine reports no context metadata)";
  if (context < benchmarkRung) {
    return `${context} - below the ${benchmarkRung} benchmark rung; a diagnostic allocation, not the documented one`;
  }
  return String(context);
}