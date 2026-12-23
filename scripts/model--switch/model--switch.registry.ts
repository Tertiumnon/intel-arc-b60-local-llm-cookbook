// The typed source of truth for what `switch --service=strata --model=<spec>` routes to, which server files it maps
// to, and the hardware/engine limits it carries. The data lives in profiles/model--switch.strata.yml (one yml per
// engine--model--quant is the profiles tree's job); this module loads it and keeps the lookup, the default and the
// engine-floor comparison typed. model--switch.registry.test.ts asserts every tag here still fullmatches the helper's
// `TAG` and that the menu mirrors the table.
//
// Before this existed the Strata model knowledge was scattered across four places that had to agree by hand (the
// family:quant regex and cross-checks in model--switch.ts, the `strataMaxContext` table, the `installedTag`
// special-case, the hand-written menu entries, the helper's `TAG` regex); a quant wired in one place but not another
// failed only at switch time - or worse, loaded a pack the engine could not run (the 2026-12-17 GSQ-RCO incident;
// see .agents/skills/adding-new-engines-or-models/SKILL.md).
//
// The other engines (xenithium, xe-serve, arcis) serve a free-form RUNNER_TAG the helper validates on the server, so
// they carry no table; only Strata maps a family:quant spec to a tag, config and runner.

import path from "node:path";
import { loadYaml } from "../yaml/yaml";
import type { StrataModel } from "./model--switch.types";

type RegistryFile = { default: string; models: StrataModel[] };

const registryFile = path.join(import.meta.dir, "..", "..", "profiles", "model--switch.strata.yml");
const registry = await loadYaml<RegistryFile>(registryFile);

export const strataModels: readonly StrataModel[] = registry.models;

/** The spec the switch falls back to when `--service=strata` is given with no `--model=`. */
export const defaultStrataSpec = registry.default;

const bySpec = new Map(strataModels.map((model) => [model.spec, model]));

/**
 * Compare two dotted engine versions segment by segment, numerically: `0.1.100` is newer than `0.1.83`, which a
 * string comparison would get wrong. Returns -1, 0 or 1. Used by the switch's engine-floor preflight to read a
 * registry `requires` against the engine version installed on the server.
 */
export const compareEngineVersions = (installed: string, minimum: string): number => {
  const left = installed.split(".").map(Number);
  const right = minimum.split(".").map(Number);
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const difference = (left[index] ?? 0) - (right[index] ?? 0);
    if (difference !== 0) return difference > 0 ? 1 : -1;
  }
  return 0;
};

/** Resolve a `family:quant` spec to its registry entry; an unknown spec fails here with the known ones listed. */
export const strataModelFor = (spec: string): StrataModel => {
  const found = bySpec.get(spec);
  if (!found) {
    throw new Error(
      `unknown Strata model "${spec}"; the registry knows ${strataModels.map((model) => model.spec).join(", ")}. ` +
        `To add one, add an entry to profiles/model--switch.strata.yml and install the matching ` +
        `run-<tag>.sh and strata-<tag>.json on the server; see the adding-new-engines-or-models skill.`,
    );
  }
  return found;
};