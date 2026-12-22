import { expect, test } from "bun:test";
import { displayName, displayNameFromId, engineFromOwnedBy, splitQuant } from "./model--switch.display";

test("display name joins server, engine, author, model and quant", () => {
  expect(displayName("llama", { author: "unsloth", model: "Qwen4-35B-A3B", quant: "UD-IQ4_XS" })).toBe(
    "arc-b60--llama--unsloth--Qwen4-35B-A3B--UD-IQ4_XS",
  );
  // A runner tag reports no author: the segment is dropped, not faked.
  expect(displayName("xe-serve", { model: "qwen4-35b", quant: "exl3-3.65" })).toBe("arc-b60--xe-serve--qwen4-35b--exl3-3.65");
  expect(displayName("arcis", { model: "qwen4-35b" })).toBe("arc-b60--arcis--qwen4-35b");
});

test("splitQuant separates the trailing quant from the model", () => {
  expect(splitQuant("Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002")).toEqual({ model: "Qwen4-35B-A3B", quant: "UD-IQ4_XS" });
  expect(splitQuant("Signal-3.8-27B-Terse-Coder.i1-Q4_K_M")).toEqual({ model: "Signal-3.8-27B-Terse-Coder.i1", quant: "Q4_K_M" });
  expect(splitQuant("Qwen3-TTS-12Hz-1.7B-Base-Q8_0")).toEqual({ model: "Qwen3-TTS-12Hz-1.7B-Base", quant: "Q8_0" });
  expect(splitQuant("qwen4-35b-exl3-3.65")).toEqual({ model: "qwen4-35b", quant: "exl3-3.65" });
  expect(splitQuant("muse-glimmer-30b-int4")).toEqual({ model: "muse-glimmer-30b", quant: "int4" });
  expect(splitQuant("qwen4-35b-a3b-w4a16")).toEqual({ model: "qwen4-35b-a3b", quant: "w4a16" });
  expect(splitQuant("plain-model")).toEqual({ model: "plain-model" });
});

test("displayNameFromId parses llama.cpp and HF ids, and leaves unknown engines alone", () => {
  expect(displayNameFromId("llama", "/models/unsloth__Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002.gguf")).toBe(
    "arc-b60--llama--unsloth--Qwen4-35B-A3B--UD-IQ4_XS",
  );
  expect(displayNameFromId("openvino", "OpenVINO/Qwen3-Coder-30B-A3B-Instruct-int4-ov")).toBe(
    "arc-b60--openvino--OpenVINO--Qwen3-Coder-30B-A3B-Instruct-int4-ov",
  );
  expect(displayNameFromId(undefined, "current-model")).toBe("current-model");
  expect(engineFromOwnedBy("llama.cpp")).toBe("llama");
  expect(engineFromOwnedBy("xenithium")).toBe("xenithium");
  expect(engineFromOwnedBy(undefined)).toBeUndefined();
  expect(engineFromOwnedBy("Some Engine")).toBeUndefined();
});