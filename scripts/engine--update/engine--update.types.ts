export type EngineId = "strata" | "llama.cpp" | "xenithium" | "xe-serve" | "inferzero" | "arcis" | "b-line";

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

// `xe-serve --version`: "xe-serve 0.18.0 (commit 34e833078fb0, kernel-pack v0.18.0/sha256 a2c1b5ec, pack-schema 1,
// api v1, features: dflash,mtp,vision,loop,tp,lora,responses-beta)". The kernel pack is part of the engine as far as
// this repo is concerned: v0.17.0 shipped Muse Glimmer *and* a mandatory 0-spill pack, and a binary running kernels
// built for another release is a failure mode this box has already paid for.
export interface XeserveVersion {
  version: string;
  commit: string;
  kernelPack: string;
  kernelSha: string;
}