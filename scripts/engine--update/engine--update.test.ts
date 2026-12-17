import { describe, expect, test } from "bun:test";

import { isNewerVersion, parseStrataVersion, servingUnits, staleStrataEngines, strataRows, STRATA_APP_PATTERN, STRATA_CONTROL_PATTERN } from "./engine--update.utils";

const banner = "strata 0.2.28 (build 0.1.75.0; python 3.14.4 at /usr/bin/python3)";
const installedVersions = { app: parseStrataVersion(STRATA_APP_PATTERN, banner), control: parseStrataVersion(STRATA_CONTROL_PATTERN, banner) };
import type { StrataUpdateCheck } from "./engine--update.types";

// Captured from `strata update --check --output json` on the B60 server on 2026-12-14.
const checkOf = (): StrataUpdateCheck => ({
  ok: true,
  control: { installed: null, offered: "0.1.80" },
  app: { offered: "0.2.31" },
  shape_engines: [
    { shape: "inkling2", installed: "0.1.70", offered: "0.1.73", status: "available" },
    { shape: "q4_lite", installed: "0.1.74", offered: "0.1.79", status: "available" },
  ],
});

describe("isNewerVersion", () => {
  test("reads a newer patch release as newer", () => {
    expect(isNewerVersion("0.2.31", "0.2.28")).toBe(true);
  });

  test("treats an equal version as not newer", () => {
    expect(isNewerVersion("0.2.28", "0.2.28")).toBe(false);
  });

  test("reads a shorter version as older", () => {
    expect(isNewerVersion("0.2", "0.2.1")).toBe(false);
  });

  test("fills missing parts with zero, so 0.3 beats 0.2.99", () => {
    expect(isNewerVersion("0.3", "0.2.99")).toBe(true);
  });

  test("refuses to compare versions that are not numbers", () => {
    expect(() => isNewerVersion("latest", "0.2.28")).toThrow("expected dot-separated numbers");
  });
});

describe("parseStrataVersion", () => {
  test("reads the app version and the Control build out of one banner line", () => {
    expect(installedVersions).toEqual({ app: "0.2.28", control: "0.1.75.0" });
  });

  test("throws when the CLI printed something else", () => {
    expect(() => parseStrataVersion(STRATA_APP_PATTERN, "command not found")).toThrow("Could not read a version");
  });
});

describe("strataRows", () => {
  test("marks every stale component and keeps fresh ones", () => {
    const rows = strataRows(checkOf(), installedVersions);
    expect(rows.map((entry) => [entry.component, entry.installed, entry.newest, entry.fresh])).toEqual([
      ["app + source", "0.2.28", "0.2.31", false],
      ["Control", "0.1.75.0", "0.1.80", false],
      ["inkling2 engine", "0.1.70", "0.1.73", false],
      ["q4_lite engine", "0.1.74", "0.1.79", false],
    ]);
  });

  test("reports a component that is already current as fresh", () => {
    const rows = strataRows({ ...checkOf(), app: { offered: "0.2.28" } }, installedVersions);
    expect(rows[0]).toEqual({ component: "app + source", installed: "0.2.28", newest: "0.2.28", fresh: true });
  });

  test("refuses to summarise a failed update check", () => {
    expect(() => strataRows({ ...checkOf(), ok: false }, installedVersions)).toThrow("unsuccessful update check");
  });
});

describe("staleStrataEngines", () => {
  test("lists the engines the feed offers a newer build for", () => {
    expect(staleStrataEngines(checkOf()).map((engine) => engine.shape)).toEqual(["inkling2", "q4_lite"]);
  });

  test("stays non-empty when only the engines are stale and the app is current", () => {
    // 2026-12-17: the checkout sat at the newest app while q4_lite stayed on 0.1.74 (the GSQ-RCO pack needs
    // 0.1.83), and the update command said "nothing to do" because it only compared the app version. Engine
    // staleness has to be its own signal, not a consequence of the checkout version.
    const currentApp = { ...checkOf(), app: { offered: "0.2.31" } };
    expect(staleStrataEngines(currentApp).map((engine) => [engine.shape, engine.installed, engine.offered])).toEqual([
      ["inkling2", "0.1.70", "0.1.73"],
      ["q4_lite", "0.1.74", "0.1.79"],
    ]);
  });

  test("is empty when every installed engine matches the offer", () => {
    const fresh = { ...checkOf(), shape_engines: checkOf().shape_engines.map((engine) => ({ ...engine, installed: engine.offered })) };
    expect(staleStrataEngines(fresh)).toEqual([]);
  });

  test("leaves an engine that is not installed alone - a fresh start pulls the current one", () => {
    const absent = { ...checkOf(), shape_engines: [{ shape: "q4_lite", installed: null, offered: "0.1.79", status: "available" }] };
    expect(staleStrataEngines(absent)).toEqual([]);
  });
});

describe("servingUnits", () => {
  test("reads every service unit out of the mirrored root helper", async () => {
    // The engine update stops these before the swap and restarts the running ones after, so the list comes from the
    // helper's SERVICES map - the authority - and this test fails the moment the mirror or the parse drifts.
    const units = await servingUnits();
    expect(units).toEqual(
      expect.arrayContaining([
        "llama-cpp.service",
        "strata.service",
        "xenithium.service",
        "xe-serve.service",
        "arcis.service",
        "openvino-model-server.service",
        "comfyui.service",
        "comfyui-3d.service",
      ]),
    );
    expect(units).toHaveLength(8);
    expect(units).toHaveLength(new Set(units).size);
  });
});