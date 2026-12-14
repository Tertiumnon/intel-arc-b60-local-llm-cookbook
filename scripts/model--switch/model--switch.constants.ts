// The one context ladder every coding service serves: llama.cpp rewrites --ctx-size for any of them, Strata,
// Xenithium gets a matching runner argument, Strata a matching config variant. openvino is archived and takes no
// context at all.
// Only these four sizes are supported; the TTS preset keeps its own fixed 4,096-token context.
export const contextSizes = [32768, 65536, 131072, 262144] as const;

// Every real task on this server is large, so the menu marks the 128K rung as the default pick. Smaller rungs stay
// selectable; they are only for finding where a model stops loading, not for benchmarking.
export const preferredContext = 131072;
