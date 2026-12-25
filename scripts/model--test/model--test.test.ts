import { afterEach, expect, test } from "bun:test";
import { benchmarkRung, completionBody, contextLine, resolveConfig, serverContextOf } from "./model--test.config";

// Bun loads the repo .env at startup, so every test here sets the variables it needs and the afterEach puts
// back whatever was there before - a test must not pass because .env happens to say 0.7, nor fail because it
// stopped saying it.
const envKeys = [
  "AI_API_URL", "AI_API_KEY",
  "SPEED_TEST_MODEL", "SPEED_TEST_ITERATIONS", "SPEED_TEST_MAX_TOKENS",
  "SPEED_TEST_TEMPERATURE", "SPEED_TEST_PROMPT", "SPEED_TEST_TIMEOUT_MS",
] as const;
const saved = new Map<string, string | undefined>();
afterEach(() => {
  for (const key of envKeys) {
    if (!saved.has(key)) continue;
    const value = saved.get(key);
    if (value === undefined) delete Bun.env[key];
    else Bun.env[key] = value;
  }
  saved.clear();
});
const setEnv = (values: Partial<Record<(typeof envKeys)[number], string | undefined>>): void => {
  for (const [key, value] of Object.entries(values) as Array<[(typeof envKeys)[number], string | undefined]>) {
    if (!saved.has(key)) saved.set(key, Bun.env[key]);
    if (value === undefined) delete Bun.env[key];
    else Bun.env[key] = value;
  }
};
const withEndpoint = (): void => setEnv({ AI_API_URL: "http://server.test:8080/v1", AI_API_KEY: "test-key" });

test("temperature is null unless the run names one, so the server default applies", () => {
  // The point of the change: an unset SPEED_TEST_TEMPERATURE must leave the field out of the request, because
  // the server's own default is the recommended sampling the switch installed from the model profile.
  withEndpoint();
  setEnv({ SPEED_TEST_TEMPERATURE: undefined });
  expect(resolveConfig([]).temperature).toBeNull();
  setEnv({ SPEED_TEST_TEMPERATURE: "" });
  expect(resolveConfig([]).temperature).toBeNull();
  setEnv({ SPEED_TEST_TEMPERATURE: " 0.7 " });
  expect(resolveConfig([]).temperature).toBe(0.7);
  setEnv({ SPEED_TEST_TEMPERATURE: "warm" });
  expect(() => resolveConfig([])).toThrow("SPEED_TEST_TEMPERATURE must be a number");
});

test("the request body carries only the fields the run names", () => {
  withEndpoint();
  setEnv({ SPEED_TEST_TEMPERATURE: undefined });
  const body = completionBody(resolveConfig([]));
  expect(Object.hasOwn(body, "temperature")).toBe(false);
  expect(Object.hasOwn(body, "reasoning")).toBe(false);
  expect(body.max_tokens).toBe(256);
  expect(body.stream).toBe(true);
  expect(body.stream_options).toEqual({ include_usage: true });
  // A named temperature and --no-reasoning travel as they were asked for.
  setEnv({ SPEED_TEST_TEMPERATURE: "1" });
  const named = completionBody({ ...resolveConfig(["--no-reasoning"]), model: "m", prompt: "p" });
  expect(named.temperature).toBe(1);
  expect(named.reasoning).toEqual({ effort: "none" });
  expect(named.model).toBe("m");
  expect(named.messages).toEqual([{ role: "user", content: "p" }]);
});

test("the documented defaults stay the documented defaults", () => {
  withEndpoint();
  setEnv({ SPEED_TEST_MODEL: undefined, SPEED_TEST_ITERATIONS: undefined, SPEED_TEST_MAX_TOKENS: undefined, SPEED_TEST_TEMPERATURE: undefined });
  const cfg = resolveConfig([]);
  expect(cfg.iterations).toBe(3);
  expect(cfg.maxTokens).toBe(256);
  expect(cfg.model).toBe("");
  expect(cfg.baseUrl).toBe("http://server.test:8080/v1");
});

test("a missing endpoint fails with the fix, not a fetch error", () => {
  setEnv({ AI_API_URL: undefined, AI_API_KEY: "test-key" });
  expect(() => resolveConfig([])).toThrow("AI_API_URL is not set");
});

test("the context comes from the engine's own metadata, and its absence is null", () => {
  // llama.cpp and Strata report meta.n_ctx, Xenithium reports max_model_len - the same two fields the quality
  // harness reads. OVMS reports neither, and a zero or missing figure is null, never a guess.
  expect(serverContextOf({ data: [{ meta: { n_ctx: 131072 } }] })).toBe(131072);
  expect(serverContextOf({ data: [{ max_model_len: 65536 }] })).toBe(65536);
  expect(serverContextOf({ data: [{ id: "x" }] })).toBeNull();
  expect(serverContextOf({ data: [{ meta: { n_ctx: 0 } }] })).toBeNull();
  expect(serverContextOf({})).toBeNull();
});

test("the report names the allocation and flags one below the rung", () => {
  expect(contextLine(benchmarkRung)).toBe(String(benchmarkRung));
  expect(contextLine(benchmarkRung + 1)).toBe(String(benchmarkRung + 1));
  expect(contextLine(65536)).toContain(`below the ${benchmarkRung} benchmark rung`);
  expect(contextLine(null)).toContain("unknown");
});