import rawStyles from "../../profiles/image--generate.style.yml";
import rawWorkflow from "../../profiles/image--generate.workflow.yml";

type Style = { file: string; checkpoint: string; trigger: string; flux: boolean };
type WorkflowNode = { class_type: string; inputs: Record<string, unknown> };
const styles = rawStyles as Record<string, Style>;
const qwenWorkflow = rawWorkflow as Record<string, WorkflowNode>;

export const imageStyleNames = ["Qwen-Image 2.1 Turbo", ...Object.keys(styles)];

export const imageWorkflow = (input: { style: string; prompt: string; width: number; height: number; seed: number }): Record<string, unknown> => {
  if (input.style === imageStyleNames[0]) {
    const result = structuredClone(qwenWorkflow);
    result["4"].inputs.prompt = input.prompt;
    result["9"].inputs.noise_seed = input.seed;
    Object.assign(result["10"].inputs, { width: input.width, height: input.height });
    return result;
  }
  if (!Object.hasOwn(styles, input.style)) throw new Error(`Unknown image style ${input.style} - run bun run switch:image`);
  const style = styles[input.style as keyof typeof styles];
  const positive = style.flux ? ["7", 0] : ["3", 0];
  const model = style.file ? "2" : "1";
  return {
    "1": { class_type: "CheckpointLoaderSimple", inputs: { ckpt_name: style.checkpoint } },
    ...(style.file ? { "2": { class_type: "LoraLoader", inputs: { model: ["1", 0], clip: ["1", 1], lora_name: style.file, strength_model: 1, strength_clip: 1 } } } : {}),
    "3": { class_type: "CLIPTextEncode", inputs: { clip: [model, 1], text: style.trigger ? `${style.trigger}, ${input.prompt}` : input.prompt } },
    "4": { class_type: "CLIPTextEncode", inputs: { clip: [model, 1], text: "" } },
    "5": { class_type: "EmptyLatentImage", inputs: { width: input.width, height: input.height, batch_size: 1 } },
    "6": { class_type: "KSampler", inputs: { model: [model, 0], positive, negative: ["4", 0], latent_image: ["5", 0], seed: input.seed, steps: 20, cfg: style.flux ? 1 : 7, sampler_name: "euler", scheduler: "simple", denoise: 1 } },
    ...(style.flux ? { "7": { class_type: "FluxGuidance", inputs: { conditioning: ["3", 0], guidance: 3.5 } } } : {}),
    "12": { class_type: "VAEDecode", inputs: { samples: ["6", 0], vae: ["1", 2] } },
    "13": { class_type: "SaveImage", inputs: { images: ["12", 0], filename_prefix: "fantasy" } },
  };
};
