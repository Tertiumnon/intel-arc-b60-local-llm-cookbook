#!/usr/bin/env bun
import { required } from "../env--read/env--read";
import type { RemoteCommand, RemoteResult } from "./ssh--run.types";

// Only a name from the local SSH config may reach ssh: an alias carries no shell metacharacter, so nothing
// read from .env can be joined into the remote command line.
const SSH_ALIAS = /^[A-Za-z0-9._-]+$/;

/** The SSH config alias every command reaches the AI server through (AI_SSH_HOST). */
export const sshHost = (): string => {
  const host = required("AI_SSH_HOST");
  if (!SSH_ALIAS.test(host)) throw new Error(`AI_SSH_HOST must be an SSH config alias such as ai-b60, got "${host}"`);
  return host;
};

const collect = async (stream: ReadableStream<Uint8Array>, echo: (text: string) => void): Promise<string> => {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const part = decoder.decode(value, { stream: true });
    text += part;
    echo(part);
  }
  return text + decoder.decode();
};

/** Run one command on the server over SSH and collect what it prints. */
export const runRemote = async ({ host, args, script, live = false }: RemoteCommand): Promise<RemoteResult> => {
  const child = Bun.spawn(["ssh", "-o", "BatchMode=yes", host, ...args], {
    stdin: script === undefined ? "ignore" : new TextEncoder().encode(script),
    stdout: "pipe",
    stderr: "pipe",
  });
  const quiet = (): void => {};
  const echo = live ? (text: string): void => void process.stdout.write(text) : quiet;
  const echoError = live ? (text: string): void => void process.stderr.write(text) : quiet;
  const stdout = await collect(child.stdout, echo);
  const stderr = await collect(child.stderr, echoError);
  return { code: await child.exited, stdout, output: `${stdout}${stderr}`.trimEnd() };
};

/** Pipe a bash script to the server's shell. The script reads its arguments from `bash -s -- ...` callers add. */
export const runScript = async (host: string, script: string, args: string[] = [], live = false): Promise<RemoteResult> =>
  runRemote({ host, args: ["bash", "-s", ...args], script, live });

export const requireSuccess = (host: string, result: RemoteResult): string => {
  if (result.code !== 0) throw new Error(`Command failed on ${host} (exit ${result.code}):\n${result.output}`);
  return result.output;
};