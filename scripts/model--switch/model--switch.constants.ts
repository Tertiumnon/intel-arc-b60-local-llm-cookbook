// The one context ladder every coding service serves: llama.cpp rewrites --ctx-size for any of them, Strata and
// arc-lab get a matching config or unit argument. openvino is archived and takes no context argument at all.
export const contextSizes = [32768, 49152, 57344, 65536, 131072] as const;

// Xenithium has no measured memory plan on the 24 GB B60 yet, so only the allocation the quality tasks need is
// offered. Widen this list from real runs recorded in content/results.md, never from an upstream benchmark.
export const xenithiumContexts = [49152] as const;