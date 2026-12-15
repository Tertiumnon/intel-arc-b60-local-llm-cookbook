import { expect, test } from "bun:test";

import { helper } from "../helper/helper";

const UNIT = `[Unit]
Description=llama.cpp SYCL server (Arc B60)

[Service]
ExecStartPre=-/usr/bin/docker rm -f llama-cpp
ExecStart=/usr/bin/docker run --rm --name llama-cpp --device /dev/dri -p 8080:8000 -v /models/gguf:/models:ro ghcr.io/ggml-org/llama.cpp:server-intel -m /models/model.gguf --host 0.0.0.0 --port 8000 --ctx-size 131072 --jinja
ExecStop=/usr/bin/docker stop llama-cpp
`;

const applySycl = async (unit: string, knob: string | null, value: string | null): Promise<string> => {
  const result = await helper({ call: { name: "apply_sycl", args: [unit, knob, value] } });
  if (!result.ok) throw new Error(`apply_sycl refused unexpectedly: ${result.error}`);
  return result.value as string;
};

const syclState = async (unit: string): Promise<Record<string, string>> => {
  const result = await helper({ call: { name: "sycl_state", args: [unit] } });
  if (!result.ok) throw new Error(`sycl_state failed: ${result.error}`);
  return result.value as Record<string, string>;
};

const replaceUnit = async (
  unit: string,
  model: string,
  context: number,
  mtp: boolean,
  projector: string | null,
  sampling: string,
  profile = "",
): Promise<string> => {
  const result = await helper({ call: { name: "replace_unit", args: [unit, model, context, mtp, projector, sampling, profile] } });
  if (!result.ok) throw new Error(`replace_unit refused unexpectedly: ${result.error}`);
  return result.value as string;
};

test("a knob lands on the docker command once", async () => {
  const updated = await applySycl(UNIT, "sparsefa", "1");
  expect(updated).toContain("-p 8080:8000 -e GGML_SYCL_SPARSE_FA=1 -v");
  expect(await syclState(updated)).toEqual({ GGML_SYCL_SPARSE_FA: "1" });
});

test("setting a knob twice replaces the value", async () => {
  const once = await applySycl(UNIT, "xmx-esimd", "0");
  const twice = await applySycl(once, "xmx-esimd", "0");
  expect(twice).toBe(once);
  expect(twice.split("GGML_SYCL_ENABLE_XMX_ESIMD").length - 1).toBe(1);
});

test("two different knobs coexist", async () => {
  const both = await applySycl(await applySycl(UNIT, "sparsefa", "1"), "graph", "1");
  expect(await syclState(both)).toEqual({ GGML_SYCL_SPARSE_FA: "1", GGML_SYCL_ENABLE_GRAPH: "1" });
});

test("unset removes only that knob and reset removes all", async () => {
  const both = await applySycl(await applySycl(UNIT, "sparsefa", "1"), "mmid-schedule", "3");
  const one = await applySycl(both, "sparsefa", null);
  expect(await syclState(one)).toEqual({ GGML_SYCL_MMID_SCHED: "3" });
  const cleared = await applySycl(both, null, null);
  expect(await syclState(cleared)).toEqual({});
  expect(cleared).toContain("-p 8080:8000 -v");
  expect(cleared).toContain("--ctx-size 131072 --jinja");
});

test("a reset on a clean unit changes nothing", async () => {
  expect(await applySycl(UNIT, null, null)).toBe(UNIT);
});

test("values outside the helper table are refused", async () => {
  for (const [knob, value] of [["sparsefa", "2"], ["sparsefa", "high"], ["xmx-gather-types", "iq4_xs"], ["graph", "yes"]] as Array<[string, string]>) {
    const result = await helper({ call: { name: "apply_sycl", args: [UNIT, knob, value] } });
    expect(result.ok).toBe(false);
    expect(result.error ?? "").not.toBe("");
  }
});

test("an unknown knob names the allowed ones", async () => {
  const result = await helper({ call: { name: "apply_sycl", args: [UNIT, "sparse-fa", "1"] } });
  expect(result.ok).toBe(false);
  expect(result.error ?? "").toContain("sparsefa");
});

test("the gather mask accepts the bit documentation lists", async () => {
  // IQ4_XS is bit 4 and Q4_K is 1024, so a combined mask has to pass the helper's pattern.
  const updated = await applySycl(UNIT, "xmx-gather-types", "1028");
  expect(await syclState(updated)).toEqual({ GGML_SYCL_XMX_GATHER_TYPES: "1028" });
});

test("a model switch keeps the tuned switches", async () => {
  const tuned = await applySycl(UNIT, "sparsefa", "1");
  const switched = await replaceUnit(tuned, "other.gguf", 65536, false, null, "", "qwen4");
  expect(await syclState(switched)).toEqual({ GGML_SYCL_SPARSE_FA: "1" });
  expect(switched).toContain("--load-mode mmap --lazy-mode on -ot per_layer_token_embd=CPU --jinja");
  expect(switched).toContain("--ctx-size 65536");
});

test("every knob in the client list is known to the helper", async () => {
  const result = await helper({ attrKeys: "SYCL_KNOBS" });
  if (!result.ok) throw new Error(`The helper exposes no knob table: ${result.error}`);
  const client = await Bun.file(`${import.meta.dir}/engine--tune.knobs.ts`).text();
  for (const knob of result.value as string[]) {
    expect(client).toContain(knob);
  }
});