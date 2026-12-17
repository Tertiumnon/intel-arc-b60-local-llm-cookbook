// Types for the model switcher, kept standalone (no runtime imports) so the data shapes read in one
// place - the *.types.ts convention the other script areas follow (engine--update, benchmark--suite,
// model--quality). The derived `Service` union stays beside the `services` constant it is computed
// from in model--switch.constants.ts; moving it here would make this the one types file with an import.

/** The Strata engine component a model needs, and the oldest version that can load it. */
export type EngineRequirement = {
  /** The run config's `exe` component id, e.g. `strata-q4-lite`. */
  component: string;
  // The oldest engine version carrying the kernels/codecs this pack uses. An older engine refuses to load the pack
  // with `strata generate: layer N's experts are ... which this engine has no GPU kernels for` and the switch then
  // fails with "strata.service stopped during startup". Check the installed version with
  // `cd /models/Strata/terminal && .venv/bin/python strata.py update --check`.
  minVersion: string;
  /** Why the floor exists, so a future reader does not have to re-derive it from the engine source. */
  why: string;
};

export type StrataModel = {
  /** The `family:quant` spec `--model=` and the menu use, e.g. `coder:IQ1_M`. */
  spec: string;
  /** The tag the server carries: `run-<tag>.sh`, `strata-<tag>.json`, and the helper argument. */
  tag: string;
  /** The menu label. */
  label: string;
  /** Context rungs the menu offers - the ones with an installed config and runner on the B60. */
  contexts: number[];
  // Hardware ceiling: a context above this crashes the engine (the KV cache does not fit beside the experts), not
  // merely a missing file, so the switch refuses it before SSH. Omitted when every ladder rung fits.
  maxContext?: number;
  /** Measured remark shown beside the choice; `undefined` when nothing has been measured for it. */
  note?: string;
  /** Set when the model needs a Strata engine newer than a fresh install ships. */
  requires?: EngineRequirement;
};