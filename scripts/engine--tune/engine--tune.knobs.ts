// The SYCL switches `bun run tune:*` can set. The server helper is the authority: it holds the same names with the
// values it accepts and refuses anything else, so this list exists only to give each one a short command name.

export type Knob = { knob: string; env: string; value: string; experiment: string; command: string };

export const knobs: readonly Knob[] = [
  {
    knob: "sparsefa",
    env: "GGML_SYCL_SPARSE_FA",
    value: "1",
    experiment: "sparse flash-attention, which is what Qwen4's full_attention_interval 4 asks for",
    command: "tune:sparsefa",
  },
  {
    knob: "mmid-schedule",
    env: "GGML_SYCL_MMID_SCHED",
    value: "3",
    experiment: "GPU-built MoE routing plus the 64-rows-per-expert override that large prompts hit",
    command: "tune:mmid",
  },
  {
    knob: "xmx-gather-types",
    env: "GGML_SYCL_XMX_GATHER_TYPES",
    value: "0",
    experiment: "XMX dequant-GEMM weight paths off, to see what they are worth",
    command: "tune:gather",
  },
  {
    knob: "xmx-esimd",
    env: "GGML_SYCL_ENABLE_XMX_ESIMD",
    value: "0",
    experiment: "XMX multi-column mat-vec off; it matters most with MTP and short prompt batches",
    command: "tune:esimd",
  },
  {
    knob: "graph",
    env: "GGML_SYCL_ENABLE_GRAPH",
    value: "1",
    experiment: "SYCL Graphs, still in development upstream and model dependent",
    command: "tune:graph",
  },
];

export const knobFor = (name: string): Knob | undefined => knobs.find((entry) => entry.knob === name || entry.command === `tune:${name}`);

export const tuneCommand = (entry: Knob): string => entry.command;