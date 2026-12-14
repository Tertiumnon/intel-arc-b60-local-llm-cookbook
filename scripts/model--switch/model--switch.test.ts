import { expect, test } from "bun:test";

import { codingArgs, codingEngines } from "./model--switch.coding";
import { describeHardware } from "./model--switch.hardware";

test("coding engines group models by engine with recommended and max contexts", async () => {
  const presets = await Bun.file("scripts/model--switch/presets.json").json() as Parameters<typeof codingEngines>[0];
  const engines = codingEngines(presets);
  expect(engines.map((engine) => engine.label)).toEqual(["llama.cpp", "Strata", "Xenithium (SYCL, experimental)"]);
  for (const engine of engines) {
    expect(engine.models.length).toBeGreaterThan(0);
    for (const model of engine.models) {
      expect(model.contexts).toContain(model.recommended);
      expect(model.contexts).toContain(model.max);
      expect(model.max).toBe(Math.max(...model.contexts));
      for (const context of model.contexts) {
        const [arg] = codingArgs(model, context);
        if (arg.startsWith("--preset=")) {
          const setting = presets[arg.slice(9)];
          expect(typeof setting === "object" ? setting.context : undefined).toBe(context);
        } else if (arg.startsWith("--context=")) {
          expect(Number(arg.slice(10))).toBe(context);
        }
      }
    }
  }
  const llama = engines[0].models;
  expect(llama.some((model) => model.label.includes("Signal-3.8-27B-Terse-Coder.i1-Q4_K_M.gguf (MTP on)"))).toBe(true);
  // Only models still on the server have presets: Terse Coder and Qwen4-35B-A3B.
  expect(llama.map((model) => model.label).sort()).toEqual([
    "mradermacher/Signal-3.8-27B-Terse-Coder-i1-GGUF/Signal-3.8-27B-Terse-Coder.i1-Q4_K_M.gguf (MTP off)",
    "mradermacher/Signal-3.8-27B-Terse-Coder-i1-GGUF/Signal-3.8-27B-Terse-Coder.i1-Q4_K_M.gguf (MTP on)",
    "unsloth/Qwen4-35B-A3B-GGUF/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf (MTP off)",
  ]);
  expect(llama.some((model) => model.args.includes("--service=arc-lab"))).toBe(false);
  expect(llama.some((model) => model.label.includes("TTS"))).toBe(false);
  const noMtp = llama.find((model) => model.args.includes("--preset=terse:no-mtp"));
  expect(noMtp).toBeDefined();
  if (!noMtp) throw new Error("Missing no-MTP Signal model");
  expect(codingArgs(noMtp, 65536)).toEqual(["--preset=terse:no-mtp:ctx64k"]);
  expect(codingArgs(noMtp, 262144)).toEqual(["--preset=terse:no-mtp:ctx256k"]);
  expect(codingArgs(noMtp, 131072)).toEqual(["--preset=terse:no-mtp"]);
  expect(() => codingArgs(noMtp, 49152)).toThrow();
  expect(() => codingArgs(noMtp, 12345)).toThrow();
  const qwen4 = llama.find((model) => model.args.includes("--preset=qwen4-35b"));
  if (!qwen4) throw new Error("Missing Qwen4-35B model");
  expect(qwen4.contexts).toEqual([32768, 65536, 131072, 262144]);
  expect(codingArgs(qwen4, 131072)).toEqual(["--preset=qwen4-35b:ctx128k"]);
  expect(() => codingArgs(qwen4, 49152)).toThrow();
  expect(() => codingArgs(qwen4, 57344)).toThrow();
  const strata = engines[1].models;
  const coder = strata[0];
  expect(coder.recommended).toBe(131072);
  expect(coder.max).toBe(262144);
  expect(codingArgs(coder, 65536)).toEqual(["--service=strata", "--model=coder:IQ1_M", "--context=65536"]);
  expect(codingArgs(coder, 131072)).toEqual(["--service=strata", "--model=coder:IQ1_M"]);
  const xenithium = engines[2].models;
  expect(xenithium).toHaveLength(1);
  expect(xenithium[0]?.contexts).toEqual([32768, 65536, 131072, 262144]);
  expect(xenithium[0]?.recommended).toBe(32768);
  expect(xenithium[0]?.max).toBe(262144);
  expect(codingArgs(xenithium[0]!, 32768)).toEqual(["--service=xenithium", "--model=qwen38-27b-w4a16", "--context=32768"]);
  expect(codingArgs(xenithium[0]!, 65536)).toEqual(["--service=xenithium", "--model=qwen38-27b-w4a16", "--context=65536"]);
  expect(codingArgs(xenithium[0]!, 262144)).toEqual(["--service=xenithium", "--model=qwen38-27b-w4a16", "--context=262144"]);
  const qwen4Strata = strata.find((model) => model.args.includes("--model=qwen4:UD-Q4_K_XL"));
  if (!qwen4Strata) throw new Error("Missing Qwen4 Strata model");
  expect(codingArgs(qwen4Strata, 65536)).toEqual(["--service=strata", "--model=qwen4:UD-Q4_K_XL"]);
  expect(codingArgs(qwen4Strata, 32768)).toEqual(["--service=strata", "--model=qwen4:UD-Q4_K_XL", "--context=32768"]);
  expect(() => codingArgs(qwen4Strata, 49152)).toThrow();
  const inkling = strata.find((model) => model.args.includes("--model=inkling-2-mini:SQ-20"));
  if (!inkling) throw new Error("Missing Inkling SQ-20 model");
  expect(inkling.recommended).toBe(32768);
  expect(inkling.max).toBe(65536);
  expect(inkling.contexts).toEqual([32768, 65536]);
  expect(codingArgs(inkling, 32768)).toEqual(["--service=strata", "--model=inkling-2-mini:SQ-20"]);
  expect(codingArgs(inkling, 65536)).toEqual(["--service=strata", "--model=inkling-2-mini:SQ-20", "--context=65536"]);
  expect(() => codingArgs(inkling, 131072)).toThrow();
});

test("hardware description lists every GPU and the system RAM", () => {
  expect(describeHardware({ gpus: [{ name: "Intel Arc Pro B60", vramGb: 24 }], systemRamGb: 31.2 })).toBe(
    "Intel Arc Pro B60 24 GB + 31.2 GB system RAM",
  );
  expect(describeHardware({ gpus: [{ name: "Intel Arc Pro B60", vramGb: 24 }, { name: "Intel Arc Pro B60", vramGb: 24 }], systemRamGb: 62.4 })).toBe(
    "Intel Arc Pro B60 24 GB + Intel Arc Pro B60 24 GB + 62.4 GB system RAM",
  );
});
