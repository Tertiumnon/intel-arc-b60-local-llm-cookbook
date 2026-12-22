// The one naming scheme for every client (VS Code, Pi, opencode): a human-readable display name built from
// {server}--{engine}--{author}--{model}--{quantization}, e.g.
//   arc-b60--llama--unsloth--Qwen4-35B-A3B--UD-IQ4_XS
// The server is always this one card, so it is a constant. The engine is the `Service` the switch picked.
// Author and quantization are omitted when the engine does not report them (runner tags like
// `qwen4-35b-exl3-3.65` carry no author); the name stays readable either way. The API `id` a client sends
// to the server is never this name - it must match `/models` exactly - this is only the label shown in the
// picker. `bun run pi` and `bun run opencode` derive it from the served id alone, because they only see
// `/models`; the switch knows the engine, author and quant, so it passes them in explicitly.

export const SERVER_NAME = "arc-b60";

export type DisplayParts = { author?: string; model: string; quant?: string };

const isQuantSegment = (segment: string): boolean =>
  /^(?:UD-)?(?:IQ\d+_[A-Z0-9][A-Z0-9_]*|Q\d+_[A-Z0-9][A-Z0-9_]*|Q\d+|SQ-\d+|int\d+|fp\d+|bf\d+|w\d+a\d+|exl3|auto)$/i.test(segment);

/** Split a model file name or runner tag into model + quantization. `Qwen4-35B-A3B-UD-IQ4_XS-00001-of-00002` ->
 * `{ model: "Qwen4-35B-A3B", quant: "UD-IQ4_XS" }`; `qwen4-35b-exl3-3.65` -> `{ model: "qwen4-35b", quant: "exl3-3.65" }`. */
export const splitQuant = (name: string): { model: string; quant?: string } => {
  const withoutShard = name.replace(/-\d+-of-\d+$/, "");
  const segments = withoutShard.split("-");
  if (segments.length < 2) return { model: withoutShard };
  const last = segments.at(-1) ?? "";
  const previous = segments.at(-2) ?? "";
  // exl3-3.65: the quant is the `exl3` segment plus its bit-width, not the bare number.
  if (/^\d+\.\d+$/.test(last) && previous.toLowerCase() === "exl3") {
    return { model: segments.slice(0, -2).join("-") || withoutShard, quant: `exl3-${last}` };
  }
  if (isQuantSegment(last)) {
    // `UD-IQ4_XS` / `UD-Q4_K_XL`: the `UD-` prefix belongs to the quant, not the model.
    if (previous.toLowerCase() === "ud") return { model: segments.slice(0, -2).join("-") || withoutShard, quant: `UD-${last}` };
    return { model: segments.slice(0, -1).join("-") || withoutShard, quant: last };
  }
  return { model: withoutShard };
};

export const displayName = (engine: string, parts: DisplayParts): string =>
  [SERVER_NAME, engine, parts.author, parts.model, parts.quant].filter(Boolean).join("--");

/** Build a display name from a served `/models` id and the engine serving it, when the engine is known. */
export const displayNameFromId = (engine: string | undefined, id: string): string => {
  if (!engine) return id;
  const clean = id.replace(/^\/models\//, "").replace(/\.gguf$/i, "");
  // llama.cpp ids are `{author}__{file}`; HF ids are `{author}/{model}`.
  if (clean.includes("__")) {
    const [author, file] = clean.split("__", 2) as [string, string];
    return displayName(engine, { author, ...splitQuant(file) });
  }
  if (clean.includes("/")) {
    const [author, rest] = clean.split("/", 2) as [string, string];
    return displayName(engine, { author, ...splitQuant(rest) });
  }
  return displayName(engine, splitQuant(clean));
};

/** Engine token for `bun run pi` / `bun run opencode`, from `/models`' `owned_by` (absent on some engines). */
export const engineFromOwnedBy = (ownedBy: string | undefined): string | undefined => {
  if (!ownedBy) return undefined;
  if (ownedBy === "llama.cpp") return "llama";
  if (/^[a-z][a-z0-9_-]*$/.test(ownedBy) && !ownedBy.includes(" ")) return ownedBy;
  return undefined;
};