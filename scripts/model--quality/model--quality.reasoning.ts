// Which reasoning levels each served model is known to accept on this B60.
//
// A `null` list means nobody has verified the model's chat template here yet, so the suite sends no
// `reasoning_effort` at all instead of a level the runtime may silently ignore or reject. Sending a level a model
// does not have makes a "medium" row indistinguishable from a non-thinking answer, which is worse than saying
// nothing was requested. Verify one short completion per level, then replace `null` with the accepted list and
// record what the check showed. Nothing below was measured except where the source says so.
//
// Keys are matched case-insensitively against the served model id or menu label; the longest match wins, so a
// specific quant can override its family.

export const reasoningLevels = ["none", "low", "medium", "high", "xhigh"] as const;

export type ReasoningSupport = { efforts: readonly string[] | null; source: string; thinkingOff?: boolean };

export const reasoningTable: Readonly<Record<string, ReasoningSupport>> = {
  "signal-3.8-27b-terse-coder": {
    efforts: ["low", "medium"],
    source: "the 2026-11-27 llama.cpp SYCL suite requested low and medium at 57,344 context and both completed (content/results.md), and a 2026-10-16 run completed low at 32,768 and 131,072; whether each level changed behaviour was not checked, high/xhigh were never tried, and 'none' was never run in any recorded suite - removed from the list 2026-12-26",
  },
  "qwen4-35b-a3b": {
    efforts: ["none", "low", "high", "xhigh"],
    source: "verified 2026-12-26 against the live Xenithium server (engine commit e3045f1): the template (src/text/chat/template_qwen4.cpp, the checkpoint's encoding_qwen4.py rendered by hand) accepts xhigh/high/low/off, aliases the OpenAI values medium/minimal/none to high/low/off, and defaults an absent field to high; 'max' was the only value rejected (HTTP 400). Live probe: none, low, medium, high and xhigh all finished stop with content. none/off pre-fill an empty think block; the other levels render a 'Reasoning effort is set to <level>.' system turn the model follows, so deliberation scales with the level but is an instruction, not a budget (jug-puzzle probe: 147/848/1049/489/254 reasoning chars at low/medium/high/xhigh/absent - the same high instruction at absent and explicit varies by sampling). medium is not listed because on this template it is the high instruction. The checkpoint's tokenizer-compat/chat_template.jinja is stricter (xhigh/high/low/off only, no aliases), and other runtimes serving this id (llama.cpp GGUF, Strata, arcis) carry different templates: unverified",
  },
  "qwen3.8": {
    efforts: null,
    source: "model cards recommend xhigh/medium/low for thinking mode, but no served GGUF's template was verified here",
  },
  inkling: {
    efforts: null,
    source: "no reasoning documentation checked for the SQ-20 build",
  },
  "muse-glimmer": {
    efforts: ["low", "medium", "high", "xhigh"],
    source: "upstream Niluthon/Xenithium docs/muse-glimmer.md and the checkpoint's chat_template.jinja: the Jinja default is xhigh and it accepts only low/medium/high/xhigh (strengths 8/32/256/512). Verified on the B60 2026-12-25 against the live Xenithium server: low, medium, high and xhigh all finished stop, and 'off' was rejected (HTTP 400). Sending no effort fell back to the xhigh default, whose thinking ran away on complex-sudoku (33,953 reasoning chars, no answer)",
  },
  // Keyed on the id b-line serves (XEN_SERVED_NAME=muse); Xenithium's own Muse serves as muse-glimmer, which the
  // longer-match rule keeps on the entry above.
  "muse": {
    efforts: null,
    thinkingOff: true,
    source: "b-line (Xenithium fork) Muse: any effort field, and an absent one, leaves the template's think block open so content stays empty and graders see nothing (observed 2026-12-26); the template kwarg enable_thinking=false with no effort is the shape that fills content, verified live on the loaded server",
  },
};

export const undeclaredReasoning: ReasoningSupport = {
  efforts: null,
  source: "there is no entry for it in scripts/model--quality/model--quality.reasoning.ts yet",
};

const supportFor = (model: string): ReasoningSupport => {
  const needle = model.toLowerCase();
  const matches = Object.keys(reasoningTable).filter((key) => needle.includes(key));
  if (!matches.length) return undeclaredReasoning;
  return reasoningTable[matches.sort((left, right) => right.length - left.length)[0]!] ?? undeclaredReasoning;
};

export type EffortPlan = {
  /** Levels to run. A single `unspecified` level means the suite runs once without asking for a level. */
  efforts: string[];
  /** False when the request must omit `reasoning_effort`. */
  sendEffort: boolean;
  /** True when the request must ask for thinking off through the template kwarg instead of an effort. */
  thinkingOff?: boolean;
  note: string;
};

/** The table entry that matches `model`, or the undeclared one. */
export const reasoningSupportFor = (model: string): ReasoningSupport => supportFor(model);

/** Resolve the requested levels against what `model` is known to accept. */
export const resolveEfforts = (requested: readonly string[], model: string): EffortPlan => {
  const support = supportFor(model);
  if (support.thinkingOff) {
    return {
      efforts: requested.length ? ["unspecified"] : [],
      sendEffort: false,
      thinkingOff: true,
      note: `${model}: ${support.source} Runs once at the template's thinking-off shape.`,
    };
  }
  if (!support.efforts) {
    return {
      efforts: requested.length ? ["unspecified"] : [],
      sendEffort: false,
      note: `${model}: no verified reasoning levels (${support.source}). Requests carry no reasoning_effort and every task runs once at the template default.`,
    };
  }
  const accepted = support.efforts.filter((level): level is string => (requested as readonly string[]).includes(level));
  // A single requested level the model does not accept (the default `high` on a template verified only up
  // to `medium`, say) falls back to the highest level the model is known to accept, so the default still
  // runs once instead of erroring on every model that never had high verified.
  if (!accepted.length && requested.length === 1) {
    const rank: Record<string, number> = { none: 0, low: 1, medium: 2, high: 3, xhigh: 4 };
    const fallback = [...support.efforts].sort((left, right) => (rank[right] ?? -1) - (rank[left] ?? -1))[0];
    if (fallback) {
      return {
        efforts: [fallback],
        sendEffort: true,
        note: `${model}: requested ${requested[0]} but its chat template is only known to accept ${support.efforts.join(", ")} (${support.source}); running at ${fallback} instead.`,
      };
    }
  }
  return {
    efforts: accepted,
    sendEffort: true,
    note: accepted.length === requested.length ? "" : `${model}: skipped ${requested.filter((level) => !accepted.includes(level)).join(", ")} - its chat template is only known to accept ${support.efforts.join(", ")} (${support.source}).`,
  };
};