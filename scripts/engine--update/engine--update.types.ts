export type EngineId = "strata" | "llama.cpp" | "xenithium";

export interface GitHubRelease {
  tag_name: string;
  published_at: string;
}

export interface RemoteResult {
  code: number;
  output: string;
}

// `strata update --check --output json`, the parts this repo uses.
export interface StrataUpdateCheck {
  ok: boolean;
  control: { installed: string | null; offered: string | null };
  app: { offered: string | null };
  shape_engines: Array<{ shape: string; installed: string | null; offered: string | null; status: string }>;
}

export interface StrataComponents {
  ok: boolean;
  families: Array<{ family: string; engines: Array<{ version: string; backend: string; active: boolean }> }>;
}

export interface VersionRow {
  component: string;
  installed: string;
  newest: string;
  fresh: boolean;
}