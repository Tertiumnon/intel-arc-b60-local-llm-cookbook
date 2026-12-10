// The one context ladder every coding service serves: llama.cpp rewrites --ctx-size for any of them, Strata,
// arc-lab and Xenithium get a matching config or runner argument. openvino is archived and takes no context at all.
// Only these four sizes are supported; the TTS preset keeps its own fixed 4,096-token context.
export const contextSizes = [32768, 65536, 131072, 262144] as const;
