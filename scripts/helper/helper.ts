import path from "node:path";

/**
 * The root helper is Python and runs on the server, so the TypeScript suites express its cases as data and this
 * module runs them through scripts/helper/helper.executor.py, one process per request.
 */
export type HelperPatch = {
  name: string;
  kind: "return" | "raise" | "noop" | "sequence" | "fixture";
  fixture?: "localPath" | "writeUnit";
  value?: unknown;
};

export type HelperRequest = {
  patches?: HelperPatch[];
  call?: { name: string; args: unknown[] };
  attr?: string;
  attrKeys?: string;
  fullmatch?: { attr: string; value: string };
  /** Read this environment variable after the call; the helper sets it in its own process, not the test's. */
  after?: string;
};

export type HelperResult = { ok: boolean; value?: unknown; error?: string; errorType?: string; stdout: string; calls: string[]; env?: string | null };

const executor = path.join(import.meta.dir, "helper.executor.py");

const interpreter = (): string => (process.platform === "win32" ? "python" : "python3");

export const helper = async (request: HelperRequest): Promise<HelperResult> => {
  const child = Bun.spawn([interpreter(), executor], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  child.stdin.write(JSON.stringify(request));
  child.stdin.end();
  const [text, problems] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text()]);
  const code = await child.exited;
  if (code !== 0) throw new Error(`The helper executor exited with ${code}: ${problems.trim() || text.trim()}`);
  try {
    return JSON.parse(text) as HelperResult;
  } catch {
    throw new Error(`The helper executor answered something that is not JSON: ${text.trim()}`);
  }
};

/** The message the helper refuses with, for the case that asserts a refusal. */
export const refusal = async (request: HelperRequest): Promise<string> => {
  const result = await helper(request);
  if (result.ok) throw new Error(`Expected a refusal, got ${JSON.stringify(result.value)}`);
  return result.error ?? "";
};

/** The patches every switch case needs: nothing touches systemd, the journal or the real /models. */
export const offline = (root: string): HelperPatch[] => [
  { name: "Path", kind: "fixture", fixture: "localPath", value: root },
  { name: "unit_state", kind: "return", value: true },
  { name: "service", kind: "noop" },
  { name: "wait_service", kind: "noop" },
  { name: "install_unit", kind: "fixture", fixture: "writeUnit" },
];