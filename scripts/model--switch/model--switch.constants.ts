// The one context ladder every coding service serves and the services the client may name. The ladder, the default
// pick and the service list are data in profiles/model--switch.constants.yml (the root helper's SERVICES map is the
// authority on the service names); this module loads them so a preset or menu entry that names an unknown context or
// service fails here, before SSH, with the usage line instead of inside the helper.
//
// Only these sizes are supported; the TTS preset keeps its own fixed 4,096-token context. openvino is archived and
// takes no context at all. Every real task on this server is large, so the menu marks the 128K rung as the default
// pick; smaller rungs stay selectable, they are only for finding where a model stops loading, not benchmarking.

import path from "node:path";
import { loadYaml } from "../yaml/yaml";

type ConstantsFile = { context_sizes: number[]; preferred_context: number; services: string[] };

const constantsFile = path.join(import.meta.dir, "..", "..", "profiles", "model--switch.constants.yml");
const config = await loadYaml<ConstantsFile>(constantsFile);

export const contextSizes = config.context_sizes as readonly number[];
export const preferredContext = config.preferred_context;
export const services = config.services as readonly string[];

// The union of service names a preset or menu entry may carry. The runtime guard stays `services.includes(...)`;
// the yml is the source, so the compiler only sees a string.
export type Service = string;