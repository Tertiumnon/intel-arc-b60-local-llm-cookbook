// Per-preset request parameters: the sampling and reasoning knobs a client puts on every completion, written into the
// Pi config (`samplingParams`) by the switch. The allowed names and ranges are data in
// profiles/model--switch.params.yml; this module loads them and validates before SSH, because a field a server
// silently ignores would look like a measurement.
//
// Why these live in model--switch.params.yml and not in model--switch.sampling.yml: the sampling yml holds llama.cpp
// *server flags* keyed by GGUF basename, and only llama.cpp has them. The engines that need per-request knobs are
// the ones whose defaults come from the checkpoint's own `generation_config.json` - arcis (b70-serve) prints
// `temperature 1.00, top-p 0.95, top-k 20` at startup and takes whatever the request does not name - so the setting
// has to travel with the model, not with the file. A preset may therefore name the sampling and the reasoning level
// a run needs, and the switch sends exactly those fields and nothing else.

import path from "node:path";
import { loadYaml } from "../yaml/yaml";

type ParamsFile = { ranges: Record<string, readonly [number, number]>; efforts: string[] };

const paramsFile = path.join(import.meta.dir, "..", "..", "profiles", "model--switch.params.yml");
const config = await loadYaml<ParamsFile>(paramsFile);

/** Accepted numeric request fields and the range each engine set accepts. */
export const paramRanges = config.ranges;

/** `reasoning_effort` levels. b70-serve refuses `medium` and maps `none` to no reasoning; `xhigh` is its ceiling. */
export const reasoningEfforts = config.efforts;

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
      if (typeof value !== "string" || !reasoningEfforts.includes(value)) {
        throw new Error(`preset ${name} params.reasoning_effort must be one of ${reasoningEfforts.join(", ")}, got ${String(value)}`);
      }
      checked.reasoning_effort = value;
      continue;
    }
    const range = paramRanges[key]!;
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