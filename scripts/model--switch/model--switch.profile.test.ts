import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, test } from "bun:test";
import { profileFileFor, recordSwitch } from "./model--switch.profile";

describe("profile lookup", () => {
  test("a Strata spec, a llama preset name and a runner tag each find their profile yml", async () => {
    expect((await profileFileFor("strata", "qwen4:UD-Q4_K_XL"))?.endsWith("profiles/strata/qwen4-35b-a3b--ud-q4_k_xl.yml")).toBe(true);
    expect((await profileFileFor("llama", "terse"))?.endsWith("profiles/llama/signal-3.8-27b-terse-coder--q4_k_m.yml")).toBe(true);
    expect((await profileFileFor("arcis", "qwen4-35b-w4a16"))?.endsWith("profiles/arcis/qwen4-35b-a3b--w4a16.yml")).toBe(true);
    expect((await profileFileFor("arcis", "muse-glimmer-30b-int4"))?.endsWith("profiles/arcis/muse-glimmer-1.5-30b--int4.yml")).toBe(true);
    // The Muse arcis yml declares its preset name too, so a --preset switch records like a runner-tag switch does.
    expect((await profileFileFor("arcis", "muse-glimmer-arcis"))?.endsWith("profiles/arcis/muse-glimmer-1.5-30b--int4.yml")).toBe(true);
    expect(await profileFileFor("llama", "no-such-preset")).toBeUndefined();
    expect(await profileFileFor("openvino", "anything")).toBeUndefined();
  });
});

describe("recording a switch", () => {
  test("replaces an earlier current block and keeps the comments above it", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "profile-"));
    const file = path.join(dir, "example.yml");
    await writeFile(file, "# leading comment\nengine: strata\nsampling:\n  top_k: 20\ncurrent:\n  identifier: old\n  context: 65536\n  switched_at: 2026-01-01T00:00:00.000Z\n");
    await recordSwitch(file, "qwen4:UD-Q4_K_XL", 131072);
    const text = await readFile(file, "utf8");
    expect(text.startsWith("# leading comment\n")).toBe(true);
    expect(text).toContain("identifier: qwen4:UD-Q4_K_XL");
    expect(text).toContain("context: 131072");
    expect(text).not.toContain("identifier: old");
    expect(text).not.toContain("context: 65536");
    await recordSwitch(file, "inkling-2-mini:SQ-20", 65536);
    const again = await readFile(file, "utf8");
    expect(again).toContain("identifier: inkling-2-mini:SQ-20");
    expect(again).not.toContain("qwen4:UD-Q4_K_XL");
  });
});