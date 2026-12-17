#!/usr/bin/env bun
import { expect, test } from "bun:test";
import { cli } from "./cli--run";

const capture = async (main: () => Promise<void>): Promise<{ message: string; exitCode: number }> => {
  const written: string[] = [];
  const original = process.stderr.write;
  const previousExitCode = process.exitCode;
  let exitCode = 0;
  process.stderr.write = ((text: string): boolean => {
    written.push(text);
    return true;
  }) as typeof process.stderr.write;
  process.exitCode = 0;
  try {
    await cli(main);
    exitCode = Number(process.exitCode ?? 0);
  } finally {
    process.stderr.write = original;
    process.exitCode = previousExitCode;
  }
  return { message: written.join(""), exitCode };
};

test("a command that fails says why and exits 1", async (): Promise<void> => {
  const result = await capture(async (): Promise<void> => {
    throw new Error("Set AI_API_KEY in the root .env (copy .env.example to .env)");
  });
  expect(result.message).toContain("Set AI_API_KEY in the root .env");
  expect(result.message.endsWith("\n")).toBe(true);
  expect(result.exitCode).toBe(1);
});

test("a command that finishes leaves the exit code alone", async (): Promise<void> => {
  const result = await capture(async (): Promise<void> => {});
  expect(result.message).toBe("");
  expect(result.exitCode).toBe(0);
});