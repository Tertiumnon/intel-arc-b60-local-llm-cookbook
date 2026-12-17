// Per-preset request parameters: the sampling and reasoning knobs a client puts on every completion, written into the
// Pi config (`samplingParams`) by the switch.
//
// Why these live in model--switch.preset.yml and not in model--switch.sampling.yml: model--switch.sampling.yml holds llama.cpp *server flags* keyed by GGUF
// basename, and only llama.cpp has them. The engines that need per-request knobs are the ones whose defaults come from
// the checkpoint's own `generation_config.json` - arcis (b70-serve) prints `temperature 1.00, top-p 0.95, top-k 20` at
// startup and takes whatever the request does not name - so the setting has to travel with the model, not with the
// file. A preset may therefore name the sampling and the reasoning level a run needs, and the switch sends exactly
// those fields and nothing else.
//
// Everything here is validated before SSH: a name the engines do not know is refused with the list of allowed names,
// because a field a server silently ignores would look like a measurement. b70-serve drops `logit_bias` in chat
// requests; `presence_penalty`, `frequency_penalty` and `min_p` are honoured (release 1.4.2: "now work. They were
// ignored before"), so only `logit_bias` is a field a preset may not send.

/** Accepted numeric request fields and the range each engine set accepts. */
export const paramRanges = {
  temperature: [0, 2],
  top_p: [0, 1],
  top_k: [1, 1000],
  min_p: [0, 1],
  presence_penalty: [-2, 2],
  frequency_penalty: [-2, 2],
  repetition_penalty: [0, 2],
  thinking_budget_tokens: [0, 262144],
} as const;

/** `reasoning_effort` levels. b70-serve refuses `medium` and maps `none` to no reasoning; `xhigh` is its ceiling. */
export const reasoningEfforts = ["none", "low", "high", "xhigh"] as const;

export type RequestParams = Partial<Record<keyof typeof paramRanges | "reasoning_effort", number | string>>;

const paramNames = [...Object.keys(paramRanges), "reasoning_effort"] as const;

/** Check a preset's `params` and return the fields to send. An absent object stays absent. */
export const validateParams = (name: string, params: RequestParams | undefined): RequestParams | undefined => {
  if (params === undefined) return undefined;
  const given = Object.keys(params);
  const unknown = given.filter((key) => !(paramNames as readonly string[]).includes(key));
  if (unknown.length) {
    throw new Error(`preset ${name} names params ${unknown.join(", ")}; a preset may carry ${paramNames.join(", ")} only`);
  }
  const checked: RequestParams = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === "reasoning_effort") {
      if (typeof value !== "string" || !(reasoningEfforts as readonly string[]).includes(value)) {
        throw new Error(`preset ${name} params.reasoning_effort must be one of ${reasoningEfforts.join(", ")}, got ${String(value)}`);
      }
      checked.reasoning_effort = value;
      continue;
    }
    const range = paramRanges[key as keyof typeof paramRanges]!;
    if (typeof value !== "number" || !Number.isFinite(value) || value < range[0] || value > range[1]) {
      throw new Error(`preset ${name} params.${key} must be a number in ${range[0]}..${range[1]}, got ${String(value)}`);
    }
    checked[key as keyof typeof paramRanges] = value;
  }
  return checked;
};

/** One line for the menu and the switch output, so a run's fields are visible where it was chosen. */
export const paramsText = (params: RequestParams | undefined): string =>
  params === undefined
    ? "-"
    : Object.entries(params).map(([key, value]) => `${key}=${value}`).join(" ") || "-";