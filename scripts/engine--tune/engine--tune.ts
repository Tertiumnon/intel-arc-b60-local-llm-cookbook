#!/usr/bin/env bun
import { parseTuneArgs, tokenKnob } from "./engine--tune.args";
import { knobs, knobFor, tuneCommand } from "./engine--tune.knobs";

// Usage — each command is one experiment, and `bun run tune:list` shows what the unit carries right now:
//   bun run tune:sparsefa        GGML_SYCL_SPARSE_FA=1      (upstream default 0)
//   bun run tune:mmid            GGML_SYCL_MMID_SCHED=3     (upstream default 1)
//   bun run tune:gather          GGML_SYCL_XMX_GATHER_TYPES=0
//   bun run tune:esimd           GGML_SYCL_ENABLE_XMX_ESIMD=0
//   bun run tune:graph           GGML_SYCL_ENABLE_GRAPH=1   (experimental upstream)
//   bun run tune:reset           remove every GGML_SYCL_* switch this cookbook manages
//   bun run tune:set -- sparsefa=1     any knob at an explicit value the helper allows
//   bun run tune:unset -- sparsefa     back to the upstream default for that one knob
//
// The switches live in llama-cpp.service as `-e NAME=VALUE` on the Docker command and only the root helper may write
// them, so this client cannot invent one: the helper owns the list, the allowed values, the backups and the rollback.
// Nothing is restarted here; the next model pick reloads the unit. No knob has been measured on this B60 yet.

const required = (name: string): string => {
  const value = Bun.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the root .env (copy .env.example to .env)`);
  return value;
};

const helper = async (args: string[]): Promise<string> => {
  const host = required("AI_SSH_HOST");
  if (!/^[A-Za-z0-9._-]+$/.test(host)) throw new Error("AI_SSH_HOST must be an SSH config alias");
  const proc = Bun.spawn(["ssh", "-o", "BatchMode=yes", host, "sudo", "-n", "/usr/local/sbin/llama-model-switch", "--sycl", ...args], { stdout: "pipe", stderr: "pipe" });
  const [out, err] = await Promise.all([new Response(proc.stdout).text(), new Response(proc.stderr).text()]);
  const code = await proc.exited;
  if (code !== 0) {
    const detail = err.trim() || out.trim();
    throw new Error(`The server refused the change (exit ${code})${detail ? `: ${detail}` : ""}. Install the current helper first with bun run install:server -- --apply`);
  }
  return out;
};

const main = async (): Promise<void> => {
  const args = parseTuneArgs(process.argv.slice(2));
  switch (args.kind) {
    case "list": {
      process.stdout.write(`${await helper(["list"])}\nOne command per knob, untested on this B60 - change one, measure, then tune:reset.\n`);
      for (const entry of knobs) process.stdout.write(`${tuneCommand(entry).padEnd(18)} sets ${entry.env}=${entry.value}: ${entry.experiment}\n`);
      process.stdout.write("tune:reset         removes every switch above\n");
      return;
    }
    case "reset": {
      process.stdout.write(await helper(["reset"]));
      return;
    }
    case "set":
    case "unset": {
      const { kind, token } = args;
      if (!token) throw new Error(`tune:${kind} needs KNOB[=VALUE] - run bun run tune:list for the names`);
      const name = tokenKnob(token);
      if (!knobFor(name)) throw new Error(`Unknown knob ${name} - run bun run tune:list; the knobs are ${knobs.map((entry) => entry.knob).join(", ")}`);
      process.stdout.write(await helper([`${kind}=${token}`]));
      return;
    }
    case "knob": {
      const { name } = args;
      const entry = knobFor(name) ?? knobs.find((item) => item.command === name);
      if (!entry) throw new Error(`Unknown tuning command ${name} - run bun run tune:list; the commands are ${knobs.map((item) => item.command).join(", ")}`);
      process.stdout.write(`${entry.command} sets ${entry.env}=${entry.value}: ${entry.experiment}
`);
      process.stdout.write(await helper([`set=${entry.knob}=${entry.value}`]));
      return;
    }
  }
};

await main().catch((error: Error) => {
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
});