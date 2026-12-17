// The one context ladder every coding service serves: llama.cpp rewrites --ctx-size for any of them, Strata,
// Xenithium gets a matching runner argument, Strata a matching config variant. openvino is archived and takes no
// context at all.
// Only these four sizes are supported; the TTS preset keeps its own fixed 4,096-token context.
export const contextSizes = [32768, 65536, 131072, 262144] as const;

// Every real task on this server is large, so the menu marks the 128K rung as the default pick. Smaller rungs stay
// selectable; they are only for finding where a model stops loading, not for benchmarking.
export const preferredContext = 131072;

// The services the client may name. The root helper's SERVICES map is the authority; this list exists so a preset or
// menu entry that names an unknown service fails here, before SSH, with the usage line instead of inside the helper.
export const services = ["llama", "strata", "xenithium", "xe-serve", "arcis", "openvino"] as const;

// The union of service names a preset or menu entry may carry. The runtime guard stays `services.includes(...)`;
// this type only lets the compiler catch a preset or menu entry that names a service that is not in the list.
export type Service = (typeof services)[number];
