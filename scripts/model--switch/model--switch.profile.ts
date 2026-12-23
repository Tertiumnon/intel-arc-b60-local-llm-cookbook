import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { loadYaml } from "../yaml/yaml";

/** The profiles tree is the single place a switch records what it ran: one yml per engine--model--quant. */
const PROFILES = path.join(import.meta.dir, "..", "..", "profiles");

/** Engine directory per service; openvino has no profiles (its only pack was removed as deprecated). */
const ENGINE_OF: Record<string, string> = {
  llama: "llama",
  strata: "strata",
  xenithium: "xenithium",
  "xe-serve": "xe-serve",
  arcis: "arcis",
};

// The one-field locator each profile yml carries (a llama preset name, a Strata spec or a runner tag) so a switch can
// find its own profile; the config facts themselves live once in the preset/strata/params ymls or the .md narrative.
type Profile = { preset?: string; spec?: string; runner?: string };

/** The profile yml whose serving block claims this switch identifier (a llama preset name, a Strata spec or a runner tag). */
export const profileFileFor = async (service: string, identifier: string): Promise<string | undefined> => {
  const engine = ENGINE_OF[service];
  if (!engine || !identifier) return undefined;
  const dir = path.join(PROFILES, engine);
  const names = await readdir(dir).catch(() => [] as string[]);
  for (const name of names.filter((file) => file.endsWith(".yml")).sort()) {
    const profile = await loadYaml<Profile>(path.join(dir, name));
    if (profile.preset === identifier || profile.spec === identifier || profile.runner === identifier) {
      return path.join(dir, name);
    }
  }
  return undefined;
};

/**
 * Record what a switch actually ran (identifier, context, date) at the end of a profile yml, replacing any earlier
 * `current:` block. Comments above the block survive because the rewrite is line-based.
 */
export const recordSwitch = async (file: string, identifier: string, context: number): Promise<void> => {
  const lines = await Bun.file(file).text().then((text) => text.split("\n"));
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i] ?? "";
    if (/^current:/.test(line)) {
      // Drop the whole top-level block: inner lines are indented, so they never match this test.
      while (i + 1 < lines.length && !/^[A-Za-z_]/.test(lines[i + 1] ?? "")) i += 1;
      continue;
    }
    kept.push(line);
  }
  while (kept.length > 0 && kept[kept.length - 1] === "") kept.pop();
  const block = ["current:", `  identifier: ${identifier}`, `  context: ${context}`, `  switched_at: ${new Date().toISOString()}`];
  await writeFile(file, `${[...kept, ...block].join("\n")}\n`);
};