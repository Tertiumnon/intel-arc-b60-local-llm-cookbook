#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";

// Usage:
//   bun run install:server               report drift between server/ and the SSH host (read-only)
//   bun run install:server -- --apply    copy changed files into place; nothing is ever restarted
//
// server/ mirrors the server filesystem: server/etc/systemd/system/strata.service installs to
// /etc/systemd/system/strata.service, and so on. The drift check covers only files that are meant
// to stay in sync (the helper and sudoers fragments); systemd unit baselines are listed but never
// compared or applied, because the helper rewrites their ExecStart on every switch. This command
// never restarts a service.

const SOURCE = join(import.meta.dir, "..", "..", "server");

const modeFor = (dest: string): string => {
  if (dest.startsWith("/etc/sudoers.d/")) return "0440";
  if (dest.startsWith("/etc/systemd/system/")) return "0644";
  if (dest.startsWith("/usr/local/sbin/")) return "0755";
  throw new Error(`No install mode known for ${dest}; add it to modeFor() in scripts/server--install/server--install.ts`);
};

interface MirroredFile {
  rel: string;
  dest: string;
}

const collect = async (dir: string, prefix = ""): Promise<MirroredFile[]> => {
  const entries = (await readdir(dir, { withFileTypes: true })).filter((entry) => entry.name !== "README.md" && !entry.name.startsWith("__pycache__"));
  const nested = await Promise.all(
    entries.map((entry) =>
      entry.isDirectory()
        ? collect(join(dir, entry.name), `${prefix}${entry.name}/`)
        : Promise.resolve([{ rel: `${prefix}${entry.name}`, dest: `/${prefix}${entry.name}` }]),
    ),
  );
  return nested.flat();
};

const sha256 = async (path: string): Promise<string> => createHash("sha256").update(await readFile(path)).digest("hex");

const required = (name: string): string => {
  const value = Bun.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the root .env (copy .env.example to .env)`);
  return value;
};

const sshHost = required("AI_SSH_HOST");
const files = (await collect(SOURCE)).sort((a, b) => a.rel.localeCompare(b.rel));
if (files.length === 0) throw new Error(`No files found under ${SOURCE}; the mirror folder is empty`);

const runRemote = async (script: string): Promise<string> => {
  const proc = Bun.spawn(["ssh", "-o", "BatchMode=yes", sshHost, "bash", "-s"], {
    stdin: new TextEncoder().encode(script),
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  if (code !== 0) throw new Error(`ssh ${sshHost} failed (exit ${code}):\n${err}`);
  return out;
};

// Files whose live copy must equal the repo: the helper and sudo rules. Unit baselines under
// /etc/systemd/system are templates; the helper rewrites them at every switch.
const synced = (dest: string): boolean => dest.startsWith("/usr/local/sbin/") || dest.startsWith("/etc/sudoers.d/");
const baselines = files.filter((file) => !synced(file.dest));
for (const file of baselines) console.log(`BASELINE ${file.dest} (template; live copy is rewritten by switches)`);

const tracked = files.filter((file) => synced(file.dest));
const remoteHashes = new Map<string, string>();
const paths = tracked.map((file) => file.dest).join("\n");
const listing = await runRemote(
  `set -euo pipefail\nwhile IFS= read -r path; do sum=$(sudo -n sha256sum "$path" 2>/dev/null | cut -d' ' -f1) && printf '%s %s\\n' "$sum" "$path"; done <<< "${paths}"`,
);
for (const line of listing.split("\n").filter(Boolean)) {
  const [hash, dest] = line.split(" ", 2) as [string, string];
  remoteHashes.set(dest, hash);
}

const changed: MirroredFile[] = [];
for (const file of tracked) {
  const local = await sha256(join(SOURCE, file.rel));
  const remote = remoteHashes.get(file.dest);
  const state = remote === undefined ? "MISSING" : remote === local ? "SAME" : "DIFFERS";
  console.log(`${state.padEnd(7)} ${file.dest}${remote === undefined ? " (not on the server)" : ""}`);
  if (state !== "SAME") changed.push(file);
}

if (!process.argv.includes("--apply")) {
  console.log(
    changed.length === 0
      ? "\nNo drift; server/ matches the host."
      : `\n${changed.length} file(s) differ; install them with: bun run install:server -- --apply`,
  );
  process.exit(changed.length === 0 ? 0 : 1);
}
if (changed.length === 0) {
  console.log("\nNothing to apply.");
  process.exit(0);
}

// Stage every changed file under one directory, then install from there so a failure partway
// through leaves no half-written destination behind more often than one atomic `install` per file can.
for (const file of changed) {
  // visudo rejects files without a final line terminator, shells reject shebang lines mid-token, and the root helper
  // is run by its own shebang, where a CR turns into "env: python3\\r: No such file or directory" on the server.
  const text = (await readFile(join(SOURCE, file.rel))).toString("utf8");
  if (!text.endsWith("\n")) throw new Error(`${file.rel} does not end with a newline; add one before installing`);
  if (text.includes("\r")) {
    throw new Error(`${file.rel} has CRLF line endings; convert it to LF (it runs on Linux) before installing`);
  }
}

const staging = `/tmp/server-install-${process.pid}`;
await runRemote(`set -euo pipefail\nrm -rf "${staging}"\nmkdir -p "${staging}"`);
for (const [index, file] of changed.entries()) {
  const proc = Bun.spawn(["scp", "-o", "BatchMode=yes", join(SOURCE, file.rel), `${sshHost}:${staging}/staged-${index}`], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const code = await proc.exited;
  if (code !== 0) throw new Error(`scp of ${file.rel} failed; check ssh access to ${sshHost}`);
}

const installScript = `set -euo pipefail
staging="${staging}"
trap 'rm -rf "$staging"' EXIT
${changed.map((file, index) => `sudo -n install -o root -g root -m ${modeFor(file.dest)} "$staging/staged-${index}" "${file.dest}"`).join("\n")}
${changed.filter((file) => file.dest.startsWith("/etc/sudoers.d/")).map((file) => `sudo -n visudo -cf "${file.dest}"`).join("\n")}
${changed.some((file) => file.dest.endsWith(".service")) ? "sudo -n systemctl daemon-reload" : "true"}
echo APPLIED
`;
console.log((await runRemote(installScript)).trim());
console.log("Installed. No service was restarted; changes take effect on the next switch or reboot.");