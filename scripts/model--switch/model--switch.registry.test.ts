import { expect, test } from "bun:test";

import { codingEngines } from "./model--switch.coding";
import { contextSizes, preferredContext } from "./model--switch.constants";
import { compareEngineVersions, defaultStrataSpec, strataModelFor, strataModels } from "./model--switch.registry";
import { helper } from "../helper/helper";

// The registry is the single source of truth for the Strata model set; these tests are what make that claim true.
// They fail the moment a model is wired in one place (menu, switch, helper TAG) but not another.

test("the registry is internally consistent", () => {
  const specs = new Set<string>();
  const tags = new Set<string>();
  for (const model of strataModels) {
    // A spec is exactly family:quant - the switch splits it on the colon to feed `setup.sh --family --model`.
    expect(model.spec.split(":")).toHaveLength(2);
    expect(model.spec).not.toContain(" ");
    expect(specs.has(model.spec)).toBe(false);
    specs.add(model.spec);
    // The tag is what the server carries; it must have the shape the helper's RUNNER_TAG accepts and be unique.
    expect(model.tag).toMatch(/^[a-z0-9][a-z0-9._-]*$/);
    expect(tags.has(model.tag)).toBe(false);
    tags.add(model.tag);
    // Contexts are the installed rungs: ascending, non-empty, and every rung is on the shared ladder.
    expect(model.contexts.length).toBeGreaterThan(0);
    expect([...model.contexts].sort((a, b) => a - b)).toEqual(model.contexts);
    for (const rung of model.contexts) expect(contextSizes.some((size) => size === rung)).toBe(true);
    // A hardware ceiling, when present, is the top installed rung (the one the engine crashes above).
    if (model.maxContext !== undefined) {
      expect(model.contexts).toContain(model.maxContext);
      expect(model.maxContext).toBe(Math.max(...model.contexts));
    }
    if (model.requires) {
      expect(model.requires.minVersion).toMatch(/^\d+\.\d+\.\d+$/);
      expect(model.requires.component).toMatch(/^strata-/);
      expect(model.requires.why.length).toBeGreaterThan(0);
    }
  }
  expect(specs.has(defaultStrataSpec)).toBe(true);
});

test("strataModelFor resolves known specs and refuses everything else with the list", () => {
  expect(strataModelFor("qwen4:UD-Q4_K_XL").tag).toBe("qwen4-ud-q4_k_xl");
  expect(strataModelFor(defaultStrataSpec).spec).toBe(defaultStrataSpec);
  // A family paired with the wrong quant is not a registry entry, so it is refused here rather than reaching the
  // helper as a confusing FileNotFoundError (the old regex+cross-check pair did this by hand).
  expect(() => strataModelFor("qwen:IQ3_XXS")).toThrow("unknown Strata model");
  expect(() => strataModelFor("qwen:IQ3_XXS")).toThrow("qwen4:UD-Q4_K_XL");
  expect(() => strataModelFor("qwen4:IQ3_XXS")).toThrow("unknown Strata model");
  // Path traversal and empty input are refused too - the registry lookup is a stricter gate than the old regex.
  expect(() => strataModelFor("../../etc/passwd")).toThrow("unknown Strata model");
  expect(() => strataModelFor("")).toThrow("unknown Strata model");
});

test("the GSQ-RCO pack declares the engine floor that made it load", () => {
  // 2026-12-17: the installed 0.1.74 engine refused this pack ("no GPU kernels for ... experts"); 0.1.83 carries the
  // codecs. The floor is typed data here so the skill doc, the menu and the switch's preflight read one answer.
  const gsq = strataModelFor("qwen4-gsq:IQ3_XXS");
  expect(gsq.requires?.minVersion).toBe("0.1.83");
  expect(gsq.requires?.component).toBe("strata-q4-lite");
  expect(gsq.requires?.why).toContain("708f480a1");
});

test("the engine-floor comparison is numeric per segment", () => {
  // The preflight compares the installed engine against a `requires` floor; segments are numbers, not strings, or
  // 0.1.100 would rank below 0.1.83 and the gate would wave through an engine it should refuse.
  expect(compareEngineVersions("0.1.83", "0.1.83")).toBe(0);
  expect(compareEngineVersions("0.1.74", "0.1.83")).toBeLessThan(0);
  expect(compareEngineVersions("0.1.100", "0.1.83")).toBeGreaterThan(0);
  expect(compareEngineVersions("0.2", "0.1.83")).toBeGreaterThan(0);
  expect(compareEngineVersions("0.1.83", "0.2")).toBeLessThan(0);
});

test("the coding menu's Strata entries mirror the registry, in order", () => {
  const strata = codingEngines({})[1].models;
  const menuSpecs = strata.map((model) => model.args.find((arg) => arg.startsWith("--model="))?.slice("--model=".length));
  expect(menuSpecs).toEqual(strataModels.map((model) => model.spec));
  for (const model of strataModels) {
    const menu = strata.find((entry) => entry.args.includes(`--model=${model.spec}`));
    if (!menu) throw new Error(`The menu is missing ${model.spec}`);
    expect(menu.label).toBe(model.label);
    expect(menu.contexts).toEqual(model.contexts);
    expect(menu.max).toBe(Math.max(...model.contexts));
    expect(menu.recommended).toBe(Math.min(Math.max(...model.contexts), preferredContext));
    expect(menu.note).toBe(model.note);
  }
});

test("every registry tag is one the server helper accepts", async () => {
  // The helper's TAG regex is the server-side authority on tag shape; the registry must stay a subset of it, base
  // tag and context variant alike, or the switch would build a tag the helper refuses.
  for (const model of strataModels) {
    expect((await helper({ fullmatch: { attr: "TAG", value: model.tag } })).value).toBe(true);
    expect((await helper({ fullmatch: { attr: "TAG", value: `${model.tag}-ctx131072` } })).value).toBe(true);
  }
});