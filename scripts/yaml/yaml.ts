import YAML from "yaml";

/**
 * Read a YAML config file. Bun parses `.yml` on static import, but the runtime loads - the preset menu,
 * the sampling table, the suite matrix (including `--matrix=<path>`), the task suite and the agent config -
 * go through here so every config shares one parser. The cast is the caller's assertion of the shape; each
 * config still validates its own fields where it is used, exactly as the old `.json()` loads did.
 */
export const loadYaml = async <T>(file: string | URL): Promise<T> => YAML.parse(await Bun.file(file).text()) as T;

/** Serialize a config back to YAML text. The quality task suite is the only config the tools write back. */
export const dumpYaml = (data: unknown): string => YAML.stringify(data);