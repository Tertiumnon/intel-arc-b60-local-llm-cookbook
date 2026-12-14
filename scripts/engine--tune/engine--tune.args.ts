// Usage — the argument shapes this script has to accept, because three callers reach it differently:
//   `bun run tune:set -- sparsefa=1`    -> argv ["sparsefa=1"], a bare token means set
//   `bun run suite` (benchmark--suite)  -> argv ["set", "sparsefa=1"]
//   the helper call inside engine--tune.ts -> argv ["set=sparsefa=1"]
// Keeping the shapes apart is what cost a server round trip on 2026-12-14: `set=sparsefa=1` was read as a knob name.

export type TuneAction = "set" | "unset";

export type TuneArgs =
  | { kind: "list" }
  | { kind: "reset" }
  | { kind: "knob"; name: string }
  | { kind: TuneAction; token: string };

const ACTIONS: readonly TuneAction[] = ["set", "unset"];

export const parseTuneArgs = (argv: readonly string[]): TuneArgs => {
  const first = argv[0] ?? "";
  if (!first || first === "list") return { kind: "list" };
  if (first === "reset") return { kind: "reset" };
  for (const action of ACTIONS) {
    if (first === action) return { kind: action, token: argv[1] ?? "" };
    if (first.startsWith(`${action}=`)) return { kind: action, token: first.slice(action.length + 1) };
  }
  if (first.includes("=")) return { kind: "set", token: first };
  return { kind: "knob", name: first.replace(/^tune:/, "") };
};

/** `sparsefa=1` -> `sparsefa`, so the knob name can be checked before anything is sent to the server. */
export const tokenKnob = (token: string): string => token.split("=")[0] ?? "";