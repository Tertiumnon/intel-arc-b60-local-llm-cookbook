import { expect, test } from "bun:test";

import { loadYaml } from "../yaml/yaml";
import { codingArgs, codingEngines, smokeFields } from "./model--switch.coding";
import { contextSizes, preferredContext, services } from "./model--switch.constants";
import { describeHardware } from "./model--switch.hardware";
import { paramRanges, paramsText, validateParams } from "./model--switch.params";

test("preset params are request fields the engines accept, and nothing else", () => {
  // 2026-12-16: the loop knobs had to travel with the model, and a field an engine ignores is worse than no field -
  // b70-serve accepts presence_penalty, frequency_penalty, min_p and logit_bias in chat requests and drops them. The
  // table is the only list of names a preset may use, and every one of them has to be checked before SSH.
  expect(validateParams("terse", undefined)).toBeUndefined();
  expect(validateParams("qwen4-arcis", { thinking_budget_tokens: 8192 })).toEqual({ thinking_budget_tokens: 8192 });
  expect(validateParams("qwen4-arcis:temp06", { temperature: 0.6, top_p: 0.95, top_k: 20 })).toEqual({ temperature: 0.6, top_p: 0.95, top_k: 20 });
  // llama.cpp's name is not b70-serve's. `repeat_penalty` is the field a preset used to carry and the engine drops, so
  // it has to be refused with the list of names it may carry instead - a no-op that reads like a measurement.
  expect(() => validateParams("p", { repeat_penalty: 1.1 } as unknown as Parameters<typeof validateParams>[1])).toThrow("a preset may carry temperature, top_p, top_k, min_p, presence_penalty, frequency_penalty, repetition_penalty, thinking_budget_tokens, reasoning_effort only");
  expect(() => validateParams("p", { temperature: 3 } as unknown as Parameters<typeof validateParams>[1])).toThrow("params.temperature must be a number in 0..2");
  expect(() => validateParams("p", { temperature: "0.6" } as unknown as Parameters<typeof validateParams>[1])).toThrow("params.temperature must be a number");
  expect(() => validateParams("p", { reasoning_effort: "max" } as unknown as Parameters<typeof validateParams>[1])).toThrow("params.reasoning_effort must be one of none, low, high, xhigh, got max");
  expect(paramsText({ temperature: 0.6, reasoning_effort: "low" })).toBe("temperature=0.6 reasoning_effort=low");
  expect(paramsText(undefined)).toBe("-");
});

test("every arcis preset carries the loop cut it was measured with", async () => {
  // The thinking budget is the only repetition-loop setting this engine has been shown to honour, so it is no longer
  // hidden in the client: it is a field on each arcis preset, and the two loop-test presets vary one knob at a time.
  const presets = await loadYaml<Record<string, { service?: string; params?: Record<string, number | string>; tested?: boolean }>>("profiles/model--switch.preset.yml");
  const arcis = Object.entries(presets).filter(([, preset]) => preset.service === "arcis");
  expect(arcis.length).toBeGreaterThanOrEqual(4);
  for (const [name, preset] of arcis) {
    expect(typeof preset.params?.thinking_budget_tokens, name).toBe("number");
  }
  for (const name of ["qwen4-arcis", "qwen4-arcis:ctx32k", "qwen4-arcis:ctx64k", "qwen4-arcis:ctx256k", "qwen4-arcis:temp06"]) {
    expect(presets[name]?.params?.thinking_budget_tokens, name).toBe(8192);
  }
  const sampling = presets["qwen4-arcis:temp06"]?.params;
  const effort = presets["qwen4-arcis:effort-low"]?.params;
  expect(sampling?.temperature).toBe(0.6);
  expect(effort?.reasoning_effort).toBe("low");
  // Muse Glimmer's recommended settings travel with its presets: the checkpoint's generation_config sampling
  // (temperature 1.0, top_p 0.95, top_k 64) plus the loop cut, so a switch never leaves sampling to the engine's
  // defaults. The base 131,072 rung was measured 2026-12-26 (20/20 quality, see profiles/arcis); the other
  // rungs load but have no speed or quality run yet, so they stay untested.
  for (const name of ["muse-glimmer-arcis", "muse-glimmer-arcis:ctx32k", "muse-glimmer-arcis:ctx64k", "muse-glimmer-arcis:ctx256k"]) {
    const muse = presets[name]?.params;
    expect(muse?.temperature, name).toBe(1);
    expect(muse?.top_p, name).toBe(0.95);
    expect(muse?.top_k, name).toBe(64);
    expect(muse?.thinking_budget_tokens, name).toBe(8192);
  }
  expect(presets["muse-glimmer-arcis"]?.tested).toBe(true);
  for (const name of ["muse-glimmer-arcis:ctx32k", "muse-glimmer-arcis:ctx64k", "muse-glimmer-arcis:ctx256k"]) {
    expect(presets[name]?.tested, name).toBe(false);
  }
  // Neither is a measurement yet: both have to be run on the card before results.md may quote them.
  expect(presets["qwen4-arcis:temp06"]?.tested).toBe(false);
  expect(presets["qwen4-arcis:effort-low"]?.tested).toBe(false);
});

test("every service the client names exists in the root helper and in the presets", async () => {
  // 2026-12-14: adding xe-serve reached the presets, the menu and the usage text, but not the allow-list that
  // validates the service, so `--preset=qwen4-xeserve` died with the usage line before it reached SSH.
  const known: readonly string[] = services;
  const helper = await Bun.file("server/usr/local/sbin/llama-model-switch").text();
  const map = /SERVICES[^=]*=\s*\{([^}]*)\}/.exec(helper)?.[1] ?? "";
  for (const service of services) {
    expect(map).toContain(`"${service}":`);
  }
  const presets = await loadYaml<Record<string, unknown>>("profiles/model--switch.preset.yml");
  for (const [name, setting] of Object.entries(presets)) {
    if (typeof setting !== "object" || setting === null) continue;
    const service = (setting as { service?: string }).service;
    if (service !== undefined) expect(known, `preset ${name}`).toContain(service);
  }
  for (const engine of codingEngines(presets as Parameters<typeof codingEngines>[0])) {
    for (const model of engine.models) {
      for (const context of model.contexts) {
        const args = codingArgs(model, context);
        const named = args.find((arg) => arg.startsWith("--service="));
        if (named) expect(known).toContain(named.slice(10));
        const preset = args.find((arg) => arg.startsWith("--preset="));
        if (preset) expect(presets).toHaveProperty(preset.slice(9));
      }
    }
  }
});

test("the client dispatches every service instead of falling through to openvino", async () => {
  // 2026-12-15: arcis reached the allow-list, the helper, the presets and the menu, but not the dispatch chain in
  // model--switch.ts, so `--service=arcis` fell into the openvino branch and failed with "openvino --model must be an
  // OpenVINO/REPO Hugging Face model". Every service needs its own branch, and the last one may not be a catch-all.
  const client = await Bun.file("scripts/model--switch/model--switch.ts").text();
  for (const service of services) {
    expect(client, service).toContain(`service === "${service}"`);
  }
});

test("every Strata model carries its context explicitly at every rung", async () => {
  // 2026-12-14: the menu's recommended rung was served at the base config's --max-context (Qwen4 at 65,536) because
  // Strata takes its size from --context and nothing said what to pass. No engine may rely on that default here.
  const presets = await loadYaml<Parameters<typeof codingEngines>[0]>("profiles/model--switch.preset.yml");
  for (const model of codingEngines(presets)[1]?.models ?? []) {
    for (const context of model.contexts) {
      const args = codingArgs(model, context);
      expect(args.filter((arg) => arg.startsWith("--context="))).toEqual([`--context=${context}`]);
    }
  }
});

test("coding engines group models by engine with recommended and max contexts", async () => {
  const presets = await loadYaml<Parameters<typeof codingEngines>[0]>("profiles/model--switch.preset.yml");
  const engines = codingEngines(presets);
  expect(engines.map((engine) => engine.label)).toEqual([
    "llama.cpp",
    "Strata",
    "Xenithium (SYCL, experimental)",
    "xe-serve (Level Zero, experimental)",
    "Intel Arc inference server (Level Zero)",
    "inferzero (Level Zero, experimental)",
    "B-Line (Xenithium fork, v1.4.0-rc1)",
  ]);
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
  // Only models still on the server have presets: Terse Coder, Qwen4-35B-A3B (once per MTP setting) and Nemochonk.
  expect(llama.map((model) => model.label.split(" - ")[0]).sort()).toEqual([
    "mradermacher/Signal-3.8-27B-Terse-Coder-i1-GGUF/Signal-3.8-27B-Terse-Coder.i1-Q4_K_M.gguf (MTP off)",
    "mradermacher/Signal-3.8-27B-Terse-Coder-i1-GGUF/Signal-3.8-27B-Terse-Coder.i1-Q4_K_M.gguf (MTP on)",
    "unsloth/NemoChonk-Nano-95B-A7B-Preview-GGUF/NemoChonk-Nano-95B-A7B-Preview-UD-IQ2_XXS.gguf (MTP off, profile nemochonk)",
    "unsloth/NemoChonk-Nano-95B-A7B-Preview-GGUF/NemoChonk-Nano-95B-A7B-Preview-UD-IQ2_XXS.gguf (MTP off, profile nemochonk-moe-cache)",
    "unsloth/NemoChonk-Nano-95B-A7B-Preview-GGUF/NemoChonk-Nano-95B-A7B-Preview-UD-IQ2_XXS.gguf (MTP on, profile nemochonk-mtp)",
    "unsloth/NemoChonk-Nano-95B-A7B-Preview-GGUF/NemoChonk-Nano-95B-A7B-Preview-UD-IQ2_XXS.gguf (MTP on, profile nemochonk-mtp-moe)",
    "unsloth/Qwen4-35B-A3B-GGUF/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf (MTP off, profile qwen4)",
    "unsloth/Qwen4-35B-A3B-GGUF/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf (MTP off, profile qwen4-moe-cache)",
    "unsloth/Qwen4-35B-A3B-GGUF/Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf (MTP on, profile qwen4)",
  ]);
  expect(llama.some((model) => model.args.includes("--service=arc-lab"))).toBe(false);
  expect(llama.some((model) => model.label.includes("TTS"))).toBe(false);
  // The three Qwen4 variants differ only by MTP and the expert cache, so the menu has to say which was measured.
  for (const preset of ["qwen4-35b", "qwen4-35b-mtp", "qwen4-35b-moe", "terse"]) {
    const note = (presets[preset] as { note?: string })?.note;
    expect(typeof note).toBe("string");
    if (!note) throw new Error(`Preset ${preset} needs a measured note`);
    const model = llama.find((item) => item.args.includes(`--preset=${preset}`));
    expect(model?.label).toContain(note);
    expect(model?.note).toBe(note);
  }
  expect(engines[1]?.models.at(-2)?.note).toContain("UD-Q4_K_XL");
  // The GSQ-RCO pack was added after that assertion was written; its menu entry says what it is.
  const gsq = engines[1]?.models.find((model) => model.args.includes("--model=qwen4-gsq:IQ3_XXS"));
  expect(gsq?.label).toContain("IQ3_XXS");
  expect(gsq?.note).toContain("uncensored");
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
  expect(qwen4.recommended).toBe(131072);
  expect(codingArgs(qwen4, 131072)).toEqual(["--preset=qwen4-35b"]);
  expect(() => codingArgs(qwen4, 49152)).toThrow();
  expect(() => codingArgs(qwen4, 57344)).toThrow();
  const qwen4Mtp = llama.find((model) => model.args.includes("--preset=qwen4-35b-mtp"));
  if (!qwen4Mtp) throw new Error("Missing Qwen4-35B MTP model");
  expect(codingArgs(qwen4Mtp, 262144)).toEqual(["--preset=qwen4-35b-mtp:ctx256k"]);
  // Every llama.cpp Qwen4 preset names the helper profile that adds the engram/expert flags.
  const presetData = presets as Record<string, { profile?: string; mtp?: boolean }>;
  for (const name of ["qwen4-35b", "qwen4-35b:ctx64k", "qwen4-35b-mtp", "qwen4-35b-mtp:ctx256k"]) {
    expect(presetData[name]?.profile).toBe("qwen4");
  }
  for (const name of ["qwen4-35b-moe", "qwen4-35b-moe:ctx256k"]) {
    expect(presetData[name]?.profile).toBe("qwen4-moe-cache");
  }
  expect(presetData["terse"]?.profile).toBeUndefined();
  const strata = engines[1].models;
  const xenithium = engines[2].models;
  expect(xenithium).toHaveLength(2);
  expect(xenithium[0]?.contexts).toEqual([32768, 65536, 131072, 262144]);
  expect(xenithium[0]?.recommended).toBe(131072);
  expect(xenithium[0]?.max).toBe(262144);
  expect(codingArgs(xenithium[0]!, 131072)).toEqual(["--service=xenithium", "--model=qwen4-35b-a3b-w4a16", "--context=131072"]);
  expect(codingArgs(xenithium[0]!, 262144)).toEqual(["--service=xenithium", "--model=qwen4-35b-a3b-w4a16", "--context=262144"]);
  // Muse Glimmer 1.5 rides the Xenithium port (PR #96) on the same ladder shape as the xe-serve Muse entry: the
  // runner caps at 131,072 and nothing is measured on this card, so the menu must not invent a number.
  const museXenithium = xenithium[1]!;
  expect(museXenithium.args).toEqual(["--service=xenithium", "--model=muse-glimmer-30b-gptq-int4", `--context=${preferredContext}`]);
  expect(museXenithium.contexts).toEqual([32768, 65536, 131072]);
  expect(museXenithium.recommended).toBe(131072);
  expect(museXenithium.max).toBe(131072);
  expect(museXenithium.note).toBeUndefined();
  expect(codingArgs(museXenithium, 131072)).toEqual(["--service=xenithium", "--model=muse-glimmer-30b-gptq-int4", "--context=131072"]);
  expect(codingArgs(museXenithium, 65536)).toEqual(["--service=xenithium", "--model=muse-glimmer-30b-gptq-int4", "--context=65536"]);
  expect(() => codingArgs(museXenithium, 49152)).toThrow();
  expect(() => codingArgs(museXenithium, 262144)).toThrow();
  const xeServe = engines[3].models;
  expect(xeServe).toHaveLength(2);
  expect(xeServe[0]?.contexts).toEqual([32768, 65536, 131072]);
  expect(codingArgs(xeServe[0]!, 131072)).toEqual(["--service=xe-serve", "--model=qwen4-35b-exl3-3.65", "--context=131072"]);
  expect(codingArgs(xeServe[0]!, 65536)).toEqual(["--service=xe-serve", "--model=qwen4-35b-exl3-3.65", "--context=65536"]);
  expect(() => codingArgs(xeServe[0]!, 262144)).toThrow();
  // Muse Glimmer 1.5 rides the ladder only up to 131,072: the int4 KV that would lift 262,144 into 22.71 GiB ships
  // with the 0.17.0 engine, and the runner's XES_MAX_CONTEXT has to agree with what the menu offers. Nothing is
  // measured for it, so the menu must not invent a number.
  const muse = xeServe[1]!;
  expect(muse.args).toEqual(["--service=xe-serve", "--model=muse-glimmer-30b-int4", `--context=${preferredContext}`]);
  expect(muse.contexts).toEqual([32768, 65536, 131072]);
  expect(muse.recommended).toBe(131072);
  expect(muse.max).toBe(131072);
  expect(muse.note).toBeUndefined();
  expect(codingArgs(muse, 131072)).toEqual(["--service=xe-serve", "--model=muse-glimmer-30b-int4", "--context=131072"]);
  expect(() => codingArgs(muse, 49152)).toThrow();
  expect(() => codingArgs(muse, 262144)).toThrow();
  const qwen4Strata = strata.find((model) => model.args.includes("--model=qwen4:UD-Q4_K_XL"));
  if (!qwen4Strata) throw new Error("Missing Qwen4 Strata model");
  expect(qwen4Strata.recommended).toBe(131072);
  expect(codingArgs(qwen4Strata, 131072)).toEqual(["--service=strata", "--model=qwen4:UD-Q4_K_XL", "--context=131072"]);
  expect(codingArgs(qwen4Strata, 65536)).toEqual(["--service=strata", "--model=qwen4:UD-Q4_K_XL", "--context=65536"]);
  expect(() => codingArgs(qwen4Strata, 32768)).toThrow();
  expect(() => codingArgs(qwen4Strata, 262144)).toThrow();
  const inkling = strata.find((model) => model.args.includes("--model=inkling-2-mini:SQ-20"));
  if (!inkling) throw new Error("Missing Inkling SQ-20 model");
  expect(inkling.recommended).toBe(65536);
  expect(inkling.max).toBe(65536);
  expect(inkling.contexts).toEqual([65536]);
  expect(codingArgs(inkling, 65536)).toEqual(["--service=strata", "--model=inkling-2-mini:SQ-20", "--context=65536"]);
  expect(() => codingArgs(inkling, 32768)).toThrow();
  expect(() => codingArgs(inkling, 131072)).toThrow();
  // The arcis rung needs ARCIS_MAX_CONTEXT=262144 and --kv-cache int8 in the runner; the helper refuses above it.
  // The Muse Glimmer entry is the v1.14.0 checkpoint, unmeasured on this card, runner capped at 131,072.
  const arcis = engines[4].models;
  expect(arcis).toHaveLength(2);
  expect(arcis[0]?.contexts).toEqual([32768, 65536, 131072, 262144]);
  expect(arcis[0]?.max).toBe(262144);
  expect(codingArgs(arcis[0]!, 262144)).toEqual(["--service=arcis", "--model=qwen4-35b-w4a16", "--context=262144"]);
  expect(codingArgs(arcis[0]!, 131072)).toEqual(["--service=arcis", "--model=qwen4-35b-w4a16", "--context=131072"]);
  expect(() => codingArgs(arcis[0]!, 49152)).toThrow();
  // The Muse row is preset-based like the llama rows: the preset carries the checkpoint's recommended sampling and
  // the thinking budget, so the menu switch applies them at every rung instead of sending nothing but --context.
  const arcisMuse = arcis[1]!;
  expect(arcisMuse.args).toEqual(["--preset=muse-glimmer-arcis"]);
  expect(arcisMuse.contexts).toEqual([32768, 65536, 131072]);
  expect(arcisMuse.recommended).toBe(131072);
  expect(arcisMuse.max).toBe(131072);
  expect(arcisMuse.note).toBeUndefined();
  expect(codingArgs(arcisMuse, 131072)).toEqual(["--preset=muse-glimmer-arcis"]);
  expect(codingArgs(arcisMuse, 65536)).toEqual(["--preset=muse-glimmer-arcis:ctx64k"]);
  expect(codingArgs(arcisMuse, 32768)).toEqual(["--preset=muse-glimmer-arcis:ctx32k"]);
  expect(() => codingArgs(arcisMuse, 49152)).toThrow();
  expect(() => codingArgs(arcisMuse, 262144)).toThrow();
  // inferzero's runner caps at 131,072 (INFERZERO_MAX_CONTEXT) and nothing is measured on this card yet, so the
  // menu offers the three lowest rungs and invents no number above them.
  const inferzero = engines[5].models;
  expect(inferzero).toHaveLength(1);
  expect(inferzero[0]?.contexts).toEqual([32768, 65536, 131072]);
  expect(inferzero[0]?.max).toBe(131072);
  expect(codingArgs(inferzero[0]!, 131072)).toEqual(["--service=inferzero", "--model=qwen4-35b", "--context=131072"]);
  expect(codingArgs(inferzero[0]!, 32768)).toEqual(["--service=inferzero", "--model=qwen4-35b", "--context=32768"]);
  expect(() => codingArgs(inferzero[0]!, 49152)).toThrow();
  expect(() => codingArgs(inferzero[0]!, 262144)).toThrow();
});

test("the strata switch enforces the registry's engine floor before it touches a unit", () => {
  // 2026-12-17: `--model=qwen4-gsq:IQ3_XXS` reached the helper with engine 0.1.74 still installed (the pack's floor
  // is 0.1.83), the unit was rewritten and died: "strata.service stopped during startup". The client now reads the
  // registry `requires` against the engine version installed on the server and refuses with the update command
  // before any SSH rewrite of a unit, so the failure names the fix instead of killing the service.
  const client = Bun.file("scripts/model--switch/model--switch.ts");
  return client.text().then((text) => {
    expect(text).toContain("strataModel.requires");
    expect(text).toContain("compareEngineVersions(installed, strataModel.requires.minVersion)");
    expect(text).toContain("bun run update:engine:strata");
    // The gate runs before the setup/switch SSH calls, not after: the ls of the engine directory precedes the
    // first ssh in the strata branch's setup heredoc.
    const gate = text.indexOf("strataModel.requires");
    const setup = text.indexOf("const setup = `set -euo pipefail");
    expect(gate).toBeGreaterThan(0);
    expect(gate).toBeLessThan(setup);
  });
});

test("every sampling field the helper names is a field the client carries, in a range no wider than the helper's", async () => {
  // The root helper is the authority on which sampling fields a switch may send, so its table is read from the mirror in
  // `server/` rather than restated here: a preset field crosses SSH once, and a name the helper does not know is dropped
  // after the connection is up. A field the client refuses is a failure before SSH; a field the client cannot carry at
  // all is a request that falls back to the checkpoint's own generation_config - a measurement that looks like a control.
  const helper = await Bun.file("server/usr/local/sbin/llama-model-switch").text();
  const table = /SAMPLING[^=]*=\s*\{([\s\S]*?)\n\}/.exec(helper)?.[1];
  if (!table) throw new Error("llama-model-switch has no SAMPLING table; the client's paramRanges cannot be checked against it, and the table's shape changed");
  const rows: Record<string, { min: number; max: number }> = {};
  for (const line of table.split("\n")) {
    const row = /"([a-z_]+)":\s*\("[^"]+",\s*(-?[0-9.]+),\s*(-?[0-9.]+)\)/.exec(line);
    if (row) rows[row[1]!] = { min: Number(row[2]), max: Number(row[3]) };
  }
  // Chat-request fields ride in a body to b70-serve, not as a llama-model-switch flag, so the helper has no row for them.
  // Same knob, two names: llama-model-switch's flag is `--repeat-penalty` (llama.cpp's `repeat_penalty`), while the chat
  // request field b70-serve reads is `repetition_penalty`. The helper is the authority on the flag name, so the alias is
  // the mapping the client owes it - and a preset carrying the chat name for the flag is a field dropped after SSH.
  const HELPER_TO_CLIENT: Record<string, string> = { repeat_penalty: "repetition_penalty" };
  // Fields that ride in a chat-request body rather than as a llama-model-switch flag, so the helper has no row for them.
  const CLIENT_ONLY = ["frequency_penalty", "repetition_penalty", "thinking_budget_tokens"] as const;
  const shared = Object.keys(paramRanges).filter((key) => key in rows);
  expect(shared.length, "the client carries fewer sampling fields than the helper names").toBeGreaterThanOrEqual(5);
  for (const key of shared) {
    const bounds = rows[key]!;
    const [low, high] = paramRanges[key as keyof typeof paramRanges]!;
    // Narrower is the client failing early, which the helper allows. Wider is a value refused here but accepted after
    // SSH - the drift these tests exist for.
    expect(low, `${key} is wider than llama-model-switch accepts (${bounds.min}..${bounds.max})`).toBeGreaterThanOrEqual(bounds.min);
    expect(high, `${key} is wider than llama-model-switch accepts (${bounds.min}..${bounds.max})`).toBeLessThanOrEqual(bounds.max);
  }
  const dropped = Object.keys(rows).filter(
    (key) => !(key in paramRanges) && !(CLIENT_ONLY as readonly string[]).includes(key) && !(HELPER_TO_CLIENT[key]! in paramRanges),
  );
  expect(dropped, `llama-model-switch names sampling fields the client silently drops: ${dropped.join(", ")}`).toEqual([]);
});

test("hardware description lists every GPU and the system RAM", () => {
  expect(describeHardware({ gpus: [{ name: "Intel Arc Pro B60", vramGb: 24 }], systemRamGb: 31.2 })).toBe(
    "Intel Arc Pro B60 24 GB + 31.2 GB system RAM",
  );
  expect(describeHardware({ gpus: [{ name: "Intel Arc Pro B60", vramGb: 24 }, { name: "Intel Arc Pro B60", vramGb: 24 }], systemRamGb: 62.4 })).toBe(
    "Intel Arc Pro B60 24 GB + Intel Arc Pro B60 24 GB + 62.4 GB system RAM",
  );
});

test("the smoke request's effort is the template's contract, per engine", () => {
  // 2026-12-22: the first Muse switch that loaded passed the switch and died in the smoke check - Muse's Jinja
  // template defaults an absent reasoning_effort to xhigh ("Reasoning strength: 512"), the server drops the
  // effort of a thinking-off request, the parser drops the to=self blocks, and the 128-token budget ran out
  // before the answer arrived: HTTP 200 with empty content. "low" is the template's minimal setting; every
  // other engine and model keeps "none", including xe-serve's Muse (a different engine and template).
  // arcis's b70-serve is harsher still: its Muse renderer refuses every reasoning_effort outside
  // low/medium/high/xhigh with HTTP 400 (src/server/chat_muse.cc), and arcis serves under the mixed-case repo id,
  // so the match there is case-insensitive.
  expect(smokeFields("xenithium", "muse-glimmer")).toEqual({ reasoning_effort: "low" });
  expect(smokeFields("xenithium", "qwen4-35b-a3b")).toEqual({ reasoning_effort: "none" });
  expect(smokeFields("xe-serve", "muse-glimmer-xeserve")).toEqual({ reasoning_effort: "none" });
  expect(smokeFields("arcis", "meta-models/Muse-Glimmer-1.5-30B-INT4")).toEqual({ reasoning_effort: "low" });
  expect(smokeFields("b-line", "nxtlvltech/Muse-Glimmer-1.5-30B-B-Line")).toEqual({ chat_template_kwargs: { enable_thinking: false } });
  expect(smokeFields("arcis", "urakozz/Qwen4-35B-A3B-W4A16-g64-AutoRound-GPTQ")).toEqual({ reasoning_effort: "none" });
  expect(smokeFields("llama", "some-model")).toEqual({ reasoning_effort: "none" });
});
