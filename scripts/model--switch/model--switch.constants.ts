// The one context ladder every coding service serves: llama.cpp rewrites --ctx-size for any of them, Strata,
// Xenithium gets a matching runner argument, Strata a matching config variant. openvino is archived and takes no
// context at all.
export const contextSizes = [32768, 49152, 57344, 65536, 131072] as const;
