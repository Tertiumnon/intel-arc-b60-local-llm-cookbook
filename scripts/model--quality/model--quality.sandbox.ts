import { randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";

import { sandboxImage } from "./model--quality.constants";
import type { Task } from "./model--quality.types";

const symbols: Record<string, string> = {
  "sort-unique": "sortUnique", debounce: "debounce", "parse-query": "parseQuery", "deep-clone": "deepClone",
  chunk: "chunk", "fix-average": "average", retry: "retry", "map-limit": "mapLimit",
  "complex-ttl-cache": "TtlCache", "complex-expression": "evaluate", "long-discount": "discountFor",
  "long-shipping": "shippingFor", "complex-merge-intervals": "mergeIntervals", "complex-topo-sort": "topoSort", "complex-get-path": "getPath",
};

// The answer runs in the Bun process itself, so the container is the isolation boundary: --network=none, read-only
// root, no capabilities, non-root user, pids/memory/cpu limits. A vm realm would be a second layer, but Bun's
// vm.SourceTextModule is a stub that throws, and the answer and the checks must share one realm anyway: on
// 2026-12-15 a correct deepClone was graded as sharing a nested object because the two lived in different realms.
// TypeScript is Bun's job - the answer and the fixtures are written as .ts and imported directly, so nothing is
// transpiled on the client.
export const verifier = String.raw`
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const p = JSON.parse(fs.readFileSync(0, "utf8"));

// The container writes its modules to /tmp. A local run of this same text passes its own directory, because "/tmp"
// resolves to the current drive root on Windows and the realm check must run anywhere.
const work = typeof p.workdir === "string" && p.workdir.length > 0 ? p.workdir : "/tmp";

// The answer runs in this process, so it can write to stdout. Inside the old vm it could not, and a stray
// process.stdout.write would land in the verdict and break the JSON. The real writer is kept for the verdict only.
const realStdout = process.stdout.write.bind(process.stdout);
process.stdout.write = () => true;
process.stderr.write = () => true;

const hostSet = setTimeout;
const hostClear = clearTimeout;

// Installed before the answer is imported, so any timer the answer schedules goes through these. Ids stay numbers
// the way a browser would hand them out; Bun's real setTimeout returns a Timeout object.
const installBase = () => {
  let next = 0;
  const pending = new Map();
  globalThis.setTimeout = (fn, ms, ...args) => {
    const id = ++next;
    pending.set(id, hostSet(() => { pending.delete(id); fn(...args); }, ms));
    return id;
  };
  globalThis.clearTimeout = (id) => { if (pending.has(id)) { hostClear(pending.get(id)); pending.delete(id); } };
  globalThis.console = { log() {}, warn() {}, error() {} };
};

// The debounce task needs a clock the checks can move. Replaces the base timers for that task only.
const installClock = () => {
  let now = 0;
  let next = 0;
  const timers = new Map();
  globalThis.setTimeout = (fn, ms, ...args) => { const id = ++next; timers.set(id, { fn, args, at: now + Number(ms) }); return id; };
  globalThis.clearTimeout = (id) => { timers.delete(id); };
  return { advance(ms) { now += ms; for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.fn(...timer.args); } } };
};

installBase();
const clock = p.symbol === "debounce" ? installClock() : undefined;
globalThis.__clock = clock;

let verdict = { token: p.token, pass: false, note: "" };
try {

const write = (specifier, source) => {
  const file = path.resolve(work, specifier.replace(/^\.\//, ""));
  // The fixture gate below already rejects anything not listed, so this guards a future fixture whose name escapes.
  if (file !== work && !file.startsWith(work + path.sep)) throw new Error("Unsupported import: " + specifier + " - it must stay inside the sandbox");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, source);
};

// The fixtures are the only modules the answer may import, so an unknown specifier is reported before the import
// ever runs, with the list of what it could have used. The character class avoids the two-character sequence that
// would end this String.raw template early.
const importPattern = /import\s+(?:[\w*{}\[\],\s$]+from\s+)?['"]([^'"]+)['"]|import\(\s*['"]([^'"]+)['"]\s*\)/g;
for (const match of p.code.matchAll(importPattern)) {
  const name = match[1] ?? match[2];
  if (!Object.hasOwn(p.fixtures, name)) throw new Error("Unsupported import: " + name + " - the code base offers " + Object.keys(p.fixtures).join(", "));
}
for (const [name, source] of Object.entries(p.fixtures)) write(name, source);
// The answer is not required to export anything, so its symbol is bound to the global this way. A module that does
// export it still works: the binding is in module scope either way.
write("./answer.ts", p.code + "\n;globalThis." + p.symbol + " = typeof " + p.symbol + " === 'undefined' ? undefined : " + p.symbol + ";");

const checks = [
  // Importing the answer for its side effect runs it and sets the global below. Imports are hoisted, so the binding
  // exists before the first line of the checks runs.
  'import "./answer.ts";',
  "const answer = (globalThis as Record<string, unknown>)[" + JSON.stringify(p.symbol) + "];",
  'if (typeof answer !== "function") throw new Error("Missing requested function or class");',
  "const " + p.symbol + " = answer;",
  "const __clock = globalThis.__clock;",
  p.tests,
].join("\n");
write("./checks.ts", checks);

await import(pathToFileURL(path.join(work, "checks.ts")).href);
verdict = { token: p.token, pass: true, note: "" };
} catch (error) {
verdict = { token: p.token, pass: false, note: String(error).slice(0, 300) };
}
// Written through the saved writer: the answer may have replaced process.stdout.write, and a verdict that never
// reaches the pipe reads as a runtime crash rather than a failed task.
realStdout(JSON.stringify(verdict));
`;

const sandboxCommand = [
  "docker", "run", "--rm", "-i", "--pull=never", "--network=none", "--read-only", "--cap-drop=ALL",
  "--security-opt=no-new-privileges", "--pids-limit=32", "--memory=256m", "--cpus=1", "--user=65534:65534",
  "--tmpfs=/tmp:rw,noexec,nosuid,nodev,size=16m", "--workdir=/tmp", sandboxImage,
  "bun", "--no-warnings", "-e", verifier,
];

const remote = `import json, resource, subprocess, sys, tempfile, uuid
name = 'quality-' + uuid.uuid4().hex
command = ${JSON.stringify(sandboxCommand)}
command[3:3] = ['--name', name]
def limit_output():
    resource.setrlimit(resource.RLIMIT_FSIZE, (1048576, 1048576))
with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
    try:
        result = subprocess.run(command, input=sys.stdin.buffer.read(), stdout=output, stderr=errors, timeout=25, preexec_fn=limit_output)
    except subprocess.TimeoutExpired:
        cleanup = subprocess.run(['docker', 'rm', '-f', name], stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=10)
        if cleanup.returncode != 0:
            sys.stderr.write('Timed-out quality sandbox could not be removed; check Docker on the AI server')
            sys.exit(1)
        print(json.dumps({'timeout': True}))
        sys.exit(0)
    errors.seek(0)
    noise = errors.read()
    if result.returncode != 0:
        # The sandbox's own words are the only way to tell a broken image from a bad answer, so they reach the user.
        tail = noise.decode('utf-8', 'replace').strip()[-400:]
        if result.returncode in (137, 143):
            sys.stderr.write('Quality sandbox was killed before it finished; the answer did not complete')
        else:
            sys.stderr.write('Quality sandbox exited with code %d; %s' % (result.returncode, tail or 'the sandbox gave no diagnostic'))
        sys.exit(1)
    output.seek(0)
    sys.stdout.buffer.write(output.read(1048576))
`;

// The ssh command that runs a python script on the server. It travels base64-encoded because on 2026-12-15 the script
// was inlined as `python3 -c '<script>'` with every single quote escaped as '\''; Bun on Windows then collapsed a
// backslash level of the argument, so the verifier's \n escapes arrived as real newlines and node refused to parse it.
// Base64 carries no quote and no backslash, so no layer between Bun, ssh and the remote shell can rewrite it.
export function sandboxRemoteCommand(script: string): string {
  // The remote shell stops receiving a command above roughly 8 KB, and the verifier plus its transport sits close to
  // that. Gzip is the fix: the script is repetitive text, so it shrinks several times over and the command stays
  // small whatever the verifier grows to.
  const encoded = gzipSync(script, { level: 9 }).toString("base64");
  return `python3 -c 'import base64,gzip;exec(gzip.decompress(base64.b64decode("${encoded}")))'`;
}

export const checkSandbox = async (options: {
  host: string;
  task: Task;
  code: string;
  fixtures: Record<string, string>;
}): Promise<{ pass: boolean; note: string }> => {
  const { host, task, code, fixtures } = options;
  // Sourced tasks carry their symbol on the task (derived from the prompt's signature); hand-written tasks use the map.
  const symbol = task.symbol ?? symbols[task.id];
  if (!symbol || !task.tests) throw new Error(`Missing checker for ${task.id} - update model--quality.task.yml and the sandbox`);
  if (!/^[A-Za-z0-9._-]+$/.test(host)) throw new Error("AI_SSH_HOST must be an SSH config alias");
  const token = randomUUID();
  const command = sandboxRemoteCommand(remote);
  const child = Bun.spawn(["ssh", "-o", "BatchMode=yes", host, command], { stdin: "pipe", stdout: "pipe", stderr: "pipe" });
  child.stdin.write(JSON.stringify({ code, tests: task.tests, symbol, fixtures, token }));
  child.stdin.end();
  const [output, error, status] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
  if (status !== 0) throw new Error(`Quality sandbox failed: ${error.trim() || "check SSH and Docker on the AI server"}`);
  let result: { token?: string; pass?: boolean; note?: string; timeout?: boolean };
  try {
    result = JSON.parse(output);
  } catch {
    // An empty pipe means the answer called process.exit or the runtime died before the verdict was written.
    throw new Error("Quality sandbox produced no verdict; the answer ended the runtime before it finished");
  }
  if (result.timeout) return { pass: false, note: "Answer or checks exceeded the 25-second sandbox limit" };
  if (result.token !== token || typeof result.pass !== "boolean" || typeof result.note !== "string") throw new Error("Quality sandbox returned an invalid verdict - check the server image");
  return { pass: result.pass, note: result.note };
};