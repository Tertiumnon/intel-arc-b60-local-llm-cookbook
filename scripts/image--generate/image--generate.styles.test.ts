import { expect, test } from "bun:test";
import { imageWorkflow } from "./image--generate.styles";

test("style choice sets the matching checkpoint, LoRA, prompt and size", (): void => {
  const base = { prompt: "A goblin", width: 768, height: 1024, seed: 42 };
  expect(imageWorkflow({ ...base, style: "DnD Darkest Fantasy" })).toMatchObject({ "1": { inputs: { ckpt_name: "sd_xl_base_1.0.safetensors" } }, "2": { inputs: { lora_name: "dnd-darkest-fantasy.safetensors" } }, "3": { inputs: { text: "dnddarkestfantasy, A goblin" } }, "5": { inputs: { width: 768, height: 1024 } }, "6": { inputs: { cfg: 7 } } });
  expect(imageWorkflow({ ...base, style: "Digital Painting DnD" })).toMatchObject({ "1": { inputs: { ckpt_name: "flux1-dev-fp8.safetensors" } }, "6": { inputs: { positive: ["7", 0], seed: 42 } } });
  expect(imageWorkflow({ ...base, style: "Qwen-Image 2.1 Turbo" })).toMatchObject({ "4": { inputs: { prompt: "A goblin" } }, "9": { inputs: { noise_seed: 42 } } });
  const unstyled = imageWorkflow({ ...base, style: "SDXL 1.0 (base)" });
  expect(unstyled).toMatchObject({ "3": { inputs: { clip: ["1", 1], text: "A goblin" } }, "6": { inputs: { model: ["1", 0] } } });
  expect(unstyled).not.toHaveProperty("2");
  expect(() => imageWorkflow({ ...base, style: "unknown" })).toThrow("Unknown image style");
});
