import { expect, test } from "bun:test";

import { codingArgs, codingChoices } from "./model--switch.coding";

test("coding choices preserve approaches, model variants, and context", async () => {
  const presets = await Bun.file("scripts/model--switch/presets.json").json() as Parameters<typeof codingChoices>[0];
  const choices = codingChoices(presets);
  for (const choice of choices) {
    expect(choice.contexts).toContain(choice.defaultContext);
    for (const context of choice.contexts) {
      const [arg] = codingArgs(choice, context);
      if (arg.startsWith("--preset=")) {
        const setting = presets[arg.slice(9)];
        expect(typeof setting === "object" ? setting.context : undefined).toBe(context);
      } else if (arg.startsWith("--context=")) {
        expect(Number(arg.slice(10))).toBe(context);
      }
    }
  }
  expect(choices.some((choice) => choice.label.includes("(Strata, IQ1_M)"))).toBe(true);
  expect(choices.some((choice) => choice.label.includes("(Strata, IQ2_XS)"))).toBe(true);
  expect(choices.some((choice) => choice.label.includes("(arc-lab, DFlash2)"))).toBe(true);
  expect(choices.some((choice) => choice.args.includes("--preset=tts-qwen3"))).toBe(false);
  expect(choices.filter((choice) => choice.label.startsWith("unsloth/Qwen3.8-27B-GGUF/Qwen3.8-27B-UD-Q4_K_XL.gguf"))).toHaveLength(1);
  const llama = choices.find((choice) => choice.args.includes("--preset=terse:no-mtp"));
  expect(llama).toBeDefined();
  if (!llama) throw new Error("Missing no-MTP Signal choice");
  expect(codingArgs(llama, 49152)).toEqual(["--preset=terse:no-mtp:ctx49k"]);
  expect(codingArgs(llama, 131072)).toEqual(["--preset=terse:no-mtp"]);
  expect(() => codingArgs(llama, 12345)).toThrow();
  const qwen4 = choices.find((choice) => choice.args.includes("--preset=qwen4-35b"));
  if (!qwen4) throw new Error("Missing Qwen4-35B choice");
  expect(qwen4.contexts).toEqual([32768, 65536, 131072]);
  expect(codingArgs(qwen4, 131072)).toEqual(["--preset=qwen4-35b:ctx128k"]);
  expect(() => codingArgs(qwen4, 49152)).toThrow();
  const strata = choices[0];
  expect(codingArgs(strata, 57344)).toEqual(["--service=strata", "--model=coder:IQ1_M", "--context=57344"]);
  expect(codingArgs(strata, 131072)).toEqual(["--service=strata", "--model=coder:IQ1_M"]);
  expect(codingArgs(choices[2], 49152)).toEqual(["--service=arc-lab", "--context=49152"]);
  const qwen4Strata = choices.find((choice) => choice.args.includes("--model=qwen4:UD-Q4_K_XL"));
  if (!qwen4Strata) throw new Error("Missing Qwen4 Strata choice");
  expect(codingArgs(qwen4Strata, 65536)).toEqual(["--service=strata", "--model=qwen4:UD-Q4_K_XL"]);
  expect(codingArgs(qwen4Strata, 49152)).toEqual(["--service=strata", "--model=qwen4:UD-Q4_K_XL", "--context=49152"]);
  const inkling = choices.find((choice) => choice.args.includes("--model=inkling-2-mini:SQ-20"));
  if (!inkling) throw new Error("Missing Inkling SQ-20 choice");
  expect(codingArgs(inkling, 57344)).toEqual(["--service=strata", "--model=inkling-2-mini:SQ-20"]);
  expect(codingArgs(inkling, 65536)).toEqual(["--service=strata", "--model=inkling-2-mini:SQ-20", "--context=65536"]);
});
