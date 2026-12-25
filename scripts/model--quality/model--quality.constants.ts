export const defaultEfforts = ["low", "medium"];
// The cap only binds when a model runs away, so it is set above the largest answer any task has needed: the
// 9,714 tokens `complex-ttl-cache` used on the December 15 arcis run, a task that is no longer shipped. An 8,192
// default truncated it on three engines, which recorded an incomplete row instead of a verdict.
export const defaultMaxTokens = 16384;
export const defaultDepth = 0.4;
export const defaultRepeat = "1";
export const contextHeadroom = 256;
// The complex tier is the one `--limit` selects a prefix of, and the complex-model comparison defaults to all of it.
// The bound is the tier's size, so the tier test in model--quality.test.ts fails when the two drift apart.
export const complexTierSize = 4;
// The default prompt target fills the server's allocation: the context the server reports, minus the output cap and
// the template headroom. On the 131,072-token rung that is 114,432, so a padded run uses the whole allocation rather
// than a fixed 30,000 that leaves most of it untested. Deriving it here keeps the guard in model--quality.ts happy by
// construction, and it follows the server instead of hardcoding a rung the host may not serve.
export const defaultContextFor = (serverContext: number, maxTokens: number): number => serverContext - maxTokens - contextHeadroom;

// Pinned by digest and pulled on the host: the sandbox runs Bun so the answers and the fixtures stay TypeScript.
export const sandboxImage = "oven/bun@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b";

// Penalties are NOT used, measured: on 2026-12-16, presence/frequency_penalty 0.3 with this exact seed turned the
// December 15 arcis baseline green runs red - `debounce` ran away to 12,362 reasoning tokens with no answer
// (finish length, deterministic across two runs) and `parse-query` produced code that did not compile, while both
// passed at 832 and 2,621-6,471 tokens with penalties 0. Penalties also did not fix the thinking loops in live use.
// The loop cut for arcis is the per-request thinking budget instead (see scripts/pi--setup); it only binds when
// reasoning overflows. The report records the sampling each run used; this restores the December 15 baseline.
export const sampling = { temperature: 0.5, top_p: 0.95, top_k: 20, min_p: 0, repeat_penalty: 1, repetition_penalty: 1, presence_penalty: 0, frequency_penalty: 0, seed: 42 };

// Per-model overrides on top of the cookbook baseline above, taken from the model's own upstream
// generation_config.json (Niluthon/Xenithium docs/muse-glimmer.md). Only keys that differ from the baseline are
// listed: Muse Glimmer's checkpoint ships temperature 1.0 and top_k 64 (top_p 0.95, no min_p or penalty).
// Keys match case-insensitively against the served model id; the longest match wins, as in the reasoning table.
export const modelSampling: Readonly<Record<string, Partial<typeof sampling>>> = {
  "muse-glimmer": { temperature: 1, top_k: 64 },
};

export const samplingFor = (model: string): typeof sampling => {
  const needle = model.toLowerCase();
  const matches = Object.keys(modelSampling).filter((key) => needle.includes(key));
  if (!matches.length) return sampling;
  return { ...sampling, ...modelSampling[matches.sort((left, right) => right.length - left.length)[0]!] };
};
