#!/usr/bin/env bun
import { readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { requireSuccess, runScript, sshHost } from "../ssh--run/ssh--run";
import { cli } from "../cli--run/cli--run";

// Usage:
//   bun run install:units             dry run: list the mirrored unit baselines missing on the host
//   bun run install:units -- --apply  install the missing ones; nothing is enabled or started
//
// server/etc/systemd/system/*.service are templates installed by hand once (server/README.md). This command
// installs only the ones that are missing - a unit that already exists is never touched, because the switch
// helper rewrites the live files - and adapts the two host-specific values the templates carry: the service
// user (the templates say "ai", the reference host's user) and the render group GID (109 on the reference
// host). The repo mirror keeps the reference values; the installed copy carries this host's.
//
// Units install disabled. Their ExecStart points at a runner script that does not exist yet; the first
// `bun run switch:*` writes it and starts the unit.

const SOURCE = join(import.meta.dir, "..", "..", "server", "etc", "systemd", "system");

export type Adaptation = { user: string; group: string; renderGid: string };

// Replace exactly the reference-host values the templates hardcode: the service user ("ai") and the
// render group GID (109). Anything else in the template stays byte-for-byte; a template that already
// carries this host's values is returned unchanged.
export const adaptUnit = (text: string, { user, group, renderGid }: Adaptation): string => {
  let adapted = text.replaceAll(/^User=ai$/gm, `User=${user}`).replaceAll(/^Group=ai$/gm, `Group=${group}`);
  if (renderGid !== "") adapted = adapted.replaceAll("--group-add=109", `--group-add=${renderGid}`);
  return adapted;
};

const detectHost = async (host: string): Promise<Adaptation> => {
  const output = requireSuccess(
    host,
    await runScript(
      host,
      `set -u
printf 'user=%s\\n' "$(id -un)"
printf 'group=%s\\n' "$(id -gn)"
render_gid="$(getent group render 2>/dev/null | cut -d: -f3)"
if [ -z "$render_gid" ] && [ -e /dev/dri/renderD128 ]; then
  render_gid="$(stat -c %g /dev/dri/renderD128 2>/dev/null)"
fi
printf 'render_gid=%s\\n' "$render_gid"`,
    ),
  );
  const values = new Map(output.split("\n").map((entry) => [entry.slice(0, entry.indexOf("=")), entry.slice(entry.indexOf("=") + 1)] as [string, string]));
  const user = values.get("user") ?? "";
  const group = values.get("group") ?? "";
  if (user === "" || group === "") throw new Error(`Could not read the server user or group over SSH (${host}); check the AI_SSH_HOST alias in .env`);
  return { user, group, renderGid: values.get("render_gid") ?? "" };
};

if (import.meta.main)
  await cli(async () => {
  const apply = process.argv.includes("--apply");
  const host = sshHost();
  const adaptation = await detectHost(host);
  if (adaptation.renderGid === "") {
    console.log(`warning: no render group found on ${host}; the ComfyUI units keep --group-add=109 - edit them if yours differs.`);
  }

  const entries = (await readdir(SOURCE)).filter((name) => name.endsWith(".service")).sort();
  if (entries.length === 0) throw new Error(`No unit baselines found under ${SOURCE}; the server/ mirror is empty`);

  const existence = requireSuccess(host, await runScript(host, `for name in "$@"; do [ -e "/etc/systemd/system/$name" ] && echo "present $name" || echo "missing $name"; done`, entries));
  const state = new Map(existence.split("\n").filter(Boolean).map((entry) => [entry.split(" ")[1] as string, entry.split(" ")[0] as string]));

  const missing = entries.filter((name) => state.get(name) !== "present");
  for (const name of entries) {
    if (state.get(name) === "present") {
      console.log(`PRESENT  ${name} (left untouched; the switch helper owns the live copy)`);
      continue;
    }
    const text = await readFile(join(SOURCE, name), "utf8");
    const adapted = adaptUnit(text, adaptation);
    const changed: string[] = [];
    if (adaptation.user !== "ai" && text.includes("User=ai")) changed.push(`User=${adaptation.user}`);
    if (adaptation.group !== "ai" && text.includes("Group=ai")) changed.push(`Group=${adaptation.group}`);
    if (adaptation.renderGid !== "" && adaptation.renderGid !== "109" && text.includes("--group-add=109")) changed.push(`--group-add=${adaptation.renderGid}`);
    console.log(`MISSING  ${name}${changed.length > 0 ? ` (installing with ${changed.join(", ")})` : " (installed as mirrored)"}`);
  }

  if (missing.length === 0) {
    console.log("\nNothing to install.");
    return;
  }
  if (!apply) {
    console.log(`\n${missing.length} unit(s) missing; install them with: bun run install:units -- --apply`);
    return;
  }

  // Same guards as install:server: the helper and units run on Linux, so a CRLF file or a missing final
  // newline is refused before anything is staged.
  for (const name of missing) {
    const text = await readFile(join(SOURCE, name), "utf8");
    if (!text.endsWith("\n")) throw new Error(`${name} does not end with a newline; add one before installing`);
    if (text.includes("\r")) throw new Error(`${name} has CRLF line endings; convert it to LF (it runs on Linux) before installing`);
  }

  const staging = `/tmp/install-units-${process.pid}`;
  await runScript(host, `set -euo pipefail\nrm -rf "${staging}"\nmkdir -p "${staging}"`);
  for (const [index, name] of missing.entries()) {
    const text = adaptUnit(await readFile(join(SOURCE, name), "utf8"), adaptation);
    const staged = join(import.meta.dir, "..", "..", "dist", `.install-units-staged-${index}`);
    await Bun.write(staged, text);
    const proc = Bun.spawn(["scp", "-o", "BatchMode=yes", staged, `${host}:${staging}/staged-${index}`], {
      stdout: "inherit",
      stderr: "inherit",
    });
    const code = await proc.exited;
    await rm(staged, { force: true });
    if (code !== 0) throw new Error(`scp of ${name} failed; check ssh access to ${host}`);
  }
  const installScript = `set -euo pipefail
staging="${staging}"
trap 'rm -rf "$staging"' EXIT
${missing.map((name, index) => `sudo -n install -o root -g root -m 0644 "$staging/staged-${index}" "/etc/systemd/system/${name}"`).join("\n")}
sudo -n systemctl daemon-reload
echo APPLIED
`;
  console.log((requireSuccess(host, await runScript(host, installScript))).trim());
  console.log(
    `\nInstalled ${missing.length} unit(s), disabled. Their ExecStart points at a runner that does not exist yet;\n` +
      `the first switch writes it. The installed copies carry this host's user and render GID - the repo mirror\n` +
      `keeps the reference values, so install:server never compares them.`,
  );
});