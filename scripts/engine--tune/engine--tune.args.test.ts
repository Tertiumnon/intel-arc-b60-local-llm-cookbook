import { expect, test } from "bun:test";

import { parseTuneArgs, tokenKnob } from "./engine--tune.args";
import { knobs, knobFor } from "./engine--tune.knobs";

test("the three argument shapes reach the same helper call", () => {
  // 2026-12-14: `set=sparsefa=1` was read as a knob name, so the suite's first knob entry failed.
  const forms = [
    ["sparsefa=1"],
    ["set", "sparsefa=1"],
    ["set=sparsefa=1"],
  ];
  for (const argv of forms) {
    expect(parseTuneArgs(argv)).toEqual({ kind: "set", token: "sparsefa=1" });
    expect(tokenKnob((parseTuneArgs(argv) as { token: string }).token)).toBe("sparsefa");
  }
});

test("unset and the list/reset commands keep their own meaning", () => {
  expect(parseTuneArgs(["unset", "sparsefa"])).toEqual({ kind: "unset", token: "sparsefa" });
  expect(parseTuneArgs(["unset=sparsefa"])).toEqual({ kind: "unset", token: "sparsefa" });
  expect(parseTuneArgs(["unset"])).toEqual({ kind: "unset", token: "" });
  expect(parseTuneArgs([])).toEqual({ kind: "list" });
  expect(parseTuneArgs(["list"])).toEqual({ kind: "list" });
  expect(parseTuneArgs(["reset"])).toEqual({ kind: "reset" });
  expect(parseTuneArgs(["tune:sparsefa"])).toEqual({ kind: "knob", name: "sparsefa" });
  expect(parseTuneArgs(["sparsefa"])).toEqual({ kind: "knob", name: "sparsefa" });
});

test("every knob this cookbook owns parses as a set, and a value keeps its own equals sign", () => {
  for (const knob of knobs) {
    expect(parseTuneArgs(["set", `${knob.knob}=7`])).toEqual({ kind: "set", token: `${knob.knob}=7` });
    expect(knobFor(knob.knob)?.knob).toBe(knob.knob);
    expect(tokenKnob("xmx-gather-types=1028")).toBe("xmx-gather-types");
  }
});
