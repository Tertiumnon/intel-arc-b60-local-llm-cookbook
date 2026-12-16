export const defaultEfforts = ["low", "medium"];
// The cap only binds when a model runs away, so it is set above the largest answer any task has needed: the
// 9,714 tokens `complex-ttl-cache` used on the December 15 arcis run. An 8,192 default truncated that task on three
// engines, which recorded an incomplete row instead of a verdict.
export const defaultMaxTokens = 16384;
export const defaultDepth = 0.4;
export const defaultRepeat = "1";
export const contextHeadroom = 256;
// The default prompt target fills the server's allocation: the context the server reports, minus the output cap and
// the template headroom. On the 131,072-token rung that is 114,432, so a padded run uses the whole allocation rather
// than a fixed 30,000 that leaves most of it untested. Deriving it here keeps the guard in model--quality.ts happy by
// construction, and it follows the server instead of hardcoding a rung the host may not serve.
export const defaultContextFor = (serverContext: number, maxTokens: number): number => serverContext - maxTokens - contextHeadroom;

// Pinned by digest and pulled on the host: the sandbox runs Bun so the answers and the fixtures stay TypeScript.
export const sandboxImage = "oven/bun@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b";

// presence_penalty/frequency_penalty break the short repetition loops seen in the arcis reasoning stream
// ("Let me do it. Let me run. …"). The engine honors these fields from 1.5.2 (before that they were silently
// ignored, upstream issue #11); the installed image is 1.9.1. min_p stays 0 because it was never the suspect.
// Untested on the server until the next quality run; the report records the sampling it used.
export const sampling = { temperature: 0.5, top_p: 0.95, top_k: 20, min_p: 0, repeat_penalty: 1, repetition_penalty: 1, presence_penalty: 0.3, frequency_penalty: 0.3, seed: 42 } as const;
