import { describe, expect, test } from "bun:test";

import path from "node:path";
import { arcisBareVersion, arcisImageTagFor, isBLineNewer, isNewerVersion, parseInferzeroRelease, parseStrataVersion, parseXeserveVersion, isXeServeNewer, servingUnits, staleStrataEngines, strataRows, STRATA_APP_PATTERN, STRATA_CONTROL_PATTERN } from "./engine--update.utils";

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
        "inferzero.service",
        "b-line.service",
        "openvino-model-server.service",
        "comfyui.service",
        "comfyui-3d.service",
      ]),
    );
    expect(units).toHaveLength(10);
    expect(units).toHaveLength(new Set(units).size);
  });
});
// Captured from `xe-serve --version` on the B60 server: 0.15.0-rc.4 before the 2026-12-21 update, 0.18.0 after it.
const xeserveBanner =
  "xe-serve 0.15.0-rc.4 (commit 388dcea096e7, kernel-pack v0.15.0-rc.4/sha256 6feb15bf, pack-schema 1, api v1, features: dflash,mtp,vision,loop,tp,lora,responses-beta)";

describe("parseXeserveVersion", () => {
  test("reads the version, the commit and the kernel pack out of the banner", () => {
    expect(parseXeserveVersion(xeserveBanner)).toEqual({
      version: "0.15.0-rc.4",
      commit: "388dcea096e7",
      kernelPack: "v0.15.0-rc.4",
      kernelSha: "6feb15bf",
    });
  });

  test("refuses output that is not the banner, and says how to read it by hand", () => {
    // A missing binary or a shell error message must not read as "version 0".
    expect(() => parseXeserveVersion("bash: line 4: xe-serve: command not found")).toThrow("Could not read an xe-serve version");
  });
});

describe("isXeServeNewer", () => {
  test("reads a newer release as newer across the release that added the Muse engine", () => {
    // 0.15.0-rc.4 -> 0.18.0 is the update that made Muse Glimmer loadable at all.
    expect(isXeServeNewer("v0.18.0", "0.15.0-rc.4")).toBe(true);
  });

  test("treats an equal version as not newer", () => {
    expect(isXeServeNewer("0.15.0-rc.4", "0.15.0-rc.4")).toBe(false);
    expect(isXeServeNewer("v0.18.0", "0.18.0")).toBe(false);
  });

  test("reads a pre-release of the same core as newer than the release itself", () => {
    expect(isXeServeNewer("0.18.0-rc.1", "0.18.0")).toBe(false);
    expect(isXeServeNewer("0.18.0", "0.18.0-rc.1")).toBe(true);
  });

  test("lets the numeric core decide when both carry a suffix", () => {
    expect(isXeServeNewer("0.17.1-rc.2", "0.15.0-rc.4")).toBe(true);
    expect(isXeServeNewer("0.15.0-rc.9", "0.15.0-rc.4")).toBe(false);
  });

  test("refuses versions that are not numbers at all", () => {
    expect(() => isXeServeNewer("latest", "0.15.0-rc.4")).toThrow("expected dot-separated numbers");
  });
});

describe("isBLineNewer", () => {
  test("reads a newer numeric core as newer, rc suffix or not", () => {
    expect(isBLineNewer("v1.5.7", "v1.4.0-rc1")).toBe(true);
    expect(isBLineNewer("v1.4.0-rc1", "v1.5.7")).toBe(false);
  });

  test("orders release candidates within one core, and a final release above any rc", () => {
    expect(isBLineNewer("v1.4.0-rc2", "v1.4.0-rc1")).toBe(true);
    expect(isBLineNewer("v1.4.0-rc1", "v1.4.0-rc2")).toBe(false);
    expect(isBLineNewer("v1.4.0", "v1.4.0-rc1")).toBe(true);
    expect(isBLineNewer("v1.4.0-rc1", "v1.4.0")).toBe(false);
    expect(isBLineNewer("v1.4.0-rc1", "v1.4.0-rc1")).toBe(false);
  });
});

describe("the xenithium update command", () => {
  test("moves a pull request head through the same command as a release tag", async () => {
    // The Muse Glimmer port (Niluthon/Xenithium#96) is pre-release work: its head is not a tag the release
    // feed can name, so the command takes --ref and fetches the PR head from the base repository. A hand-typed
    // checkout is what the 2026-12-21 xe-serve incident rules out.
    const source = await Bun.file(path.resolve(import.meta.dir, "../xenithium--update/xenithium--update.ts")).text();
    expect(source).toContain("--ref=");
    expect(source).toContain("refs/pull/");
    expect(source).toContain("git checkout --detach");
  });

  test("refuses a tag and a ref together rather than picking one", async () => {
    const source = await Bun.file(path.resolve(import.meta.dir, "../xenithium--update/xenithium--update.ts")).text();
    expect(source).toContain("Pass either --tag= or --ref=, not both");
  });
});

describe("the xe-serve update command", () => {
  test("updates the service the root helper owns, not one it does not", async () => {
    // update:engine:xe-serve stops and restarts whatever is serving, and it must be the same unit the switcher
    // writes: the command reads no unit name of its own, so a rename in SERVICES has to break this test.
    const source = await Bun.file(path.resolve(import.meta.dir, "../xeserve--update/xeserve--update.ts")).text();
    expect(source).toContain("servingUnits()");
    expect(source).not.toMatch(/systemctl\s+(stop|start)\s+"?(llama-cpp|strata|xenithium|arcis)\.service/);
    expect(await servingUnits()).toContain("xe-serve.service");
  });

  test("stops the services before the build and starts them again whatever happens", async () => {
    // 2026-12-21: a hand-run update left the symlink pointing at a binary that did not exist yet, and a switch inside
    // that window died with exit 127. The finally block is what makes that window impossible to leave open.
    // Compared inside the command body only: the header comment names install.sh long before the call site.
    const source = await Bun.file(path.resolve(import.meta.dir, "../xeserve--update/xeserve--update.ts")).text();
    const main = source.slice(source.indexOf("await cli(async () => {"));
    const stop = main.indexOf('changeUnits("stop"');
    const build = main.indexOf("await install()");
    const start = main.indexOf('changeUnits("start"');
    expect(stop).toBeGreaterThan(-1);
    expect(build).toBeGreaterThan(stop);
    expect(main).toContain("} finally {");
    expect(start).toBeGreaterThan(main.indexOf("} finally {"));
  });

  test("takes the rollback copy before it stops anything", async () => {
    const source = await Bun.file(path.resolve(import.meta.dir, "../xeserve--update/xeserve--update.ts")).text();
    expect(source.indexOf("await backupState(installed)")).toBeLessThan(source.indexOf("await activeServingUnits()"));
  });
});

describe("parseInferzeroRelease", () => {
  test("reads the tag and commit out of a release dir name", () => {
    expect(parseInferzeroRelease("inferzero-2026.12.25.01-c4276a48-linux-x64")).toEqual({ tag: "2026.12.25.01", sha: "c4276a48" });
  });

  test("returns null for anything that is not a release dir", () => {
    // A dangling symlink or a hand-renamed folder must read as "not a release", never as version 0.
    expect(parseInferzeroRelease("current")).toBeNull();
    expect(parseInferzeroRelease("inferzero-2026.12.25.01-c4276a48-linux-arm64")).toBeNull();
  });
});

describe("the inferzero update command", () => {
  test("updates the service the root helper owns, not one it does not", async () => {
    const source = await Bun.file(path.resolve(import.meta.dir, "../inferzero--update/inferzero--update.ts")).text();
    expect(source).toContain("servingUnits()");
    expect(source).not.toMatch(/systemctl\s+(stop|start)\s+"?(llama-cpp|strata|xenithium|arcis)\.service/);
    expect(await servingUnits()).toContain("inferzero.service");
  });

  test("stops the services before the swap and starts them again whatever happens", async () => {
    // The swap moves `current`, which every runner execs through; the finally block is what makes it impossible to
    // leave a window where a unit starts against a missing directory.
    const source = await Bun.file(path.resolve(import.meta.dir, "../inferzero--update/inferzero--update.ts")).text();
    const main = source.slice(source.indexOf("await cli(async () => {"));
    const stop = main.indexOf('changeUnits("stop"');
    const swap = main.indexOf("await swapLink(dirName)");
    const start = main.indexOf('changeUnits("start"');
    expect(stop).toBeGreaterThan(-1);
    expect(swap).toBeGreaterThan(stop);
    expect(main).toContain("} finally {");
    expect(start).toBeGreaterThan(main.indexOf("} finally {"));
  });

  test("takes the rollback copy before it stops anything", async () => {
    const source = await Bun.file(path.resolve(import.meta.dir, "../inferzero--update/inferzero--update.ts")).text();
    expect(source.indexOf("await backupState(installed)")).toBeLessThan(source.indexOf("await activeServingUnits()"));
  });
});

describe("arcis image tags", () => {
  test("a bare release version takes the B60 build suffix, a v-prefix stripped", () => {
    expect(arcisImageTagFor("1.14.0")).toBe("1.14.0-bmg-g21");
    expect(arcisImageTagFor("v1.14.0")).toBe("1.14.0-bmg-g21");
  });

  test("a tag that already carries a suffix or another shape is used as given", () => {
    expect(arcisImageTagFor("1.14.0-bmg-g21")).toBe("1.14.0-bmg-g21");
    expect(arcisImageTagFor("1.14.0-cri")).toBe("1.14.0-cri");
  });

  test("the version core of a tag drops the build suffix", () => {
    expect(arcisBareVersion("1.14.0-bmg-g21")).toBe("1.14.0");
    expect(arcisBareVersion("1.9.1")).toBe("1.9.1");
  });
});

describe("the arcis update command", () => {
  test("moves the engine without stopping any serving unit", async () => {
    // The update is a docker pull plus a rewrite of the runners' image references: both images exist for the whole
    // window, a pull never touches a running container, and the runner text is read at the next start - so the
    // 2026-12-21 xe-serve stop/start dance does not apply, and the command must not grow one.
    const source = await Bun.file(path.resolve(import.meta.dir, "../arcis--update/arcis--update.ts")).text();
    expect(source).not.toMatch(/systemctl\s+(stop|start|restart)/);
    expect(source).toContain("docker pull --quiet");
  });

  test("pulls the image, saves the rollback state, then rewrites the runners and verifies the rewrite", async () => {
    const source = await Bun.file(path.resolve(import.meta.dir, "../arcis--update/arcis--update.ts")).text();
    const main = source.slice(source.indexOf("await cli(async () => {"));
    const pull = main.indexOf("docker pull --quiet");
    const backup = main.indexOf("await backupState(installed)");
    const rewrite = main.indexOf("await rewriteRunners(installed, target)");
    expect(pull).toBeGreaterThan(-1);
    expect(backup).toBeGreaterThan(pull);
    expect(rewrite).toBeGreaterThan(backup);
    // The rewrite re-reads the runners' tags and refuses to pass unless they all name the target.
    expect(source).toContain("after the rewrite");
  });

  test("refuses an image whose version label disagrees with its tag", async () => {
    const source = await Bun.file(path.resolve(import.meta.dir, "../arcis--update/arcis--update.ts")).text();
    expect(source).toContain("org.opencontainers.image.version");
    expect(source).toContain("it is not the release's image");
  });
});
