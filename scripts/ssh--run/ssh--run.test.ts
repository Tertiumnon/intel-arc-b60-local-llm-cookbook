#!/usr/bin/env bun
import { expect, test } from "bun:test";
import { requireSuccess, sshHost } from "./ssh--run";

const withHost = async (value: string | undefined, run: () => void): Promise<void> => {
  const previous = Bun.env.AI_SSH_HOST;
  if (value === undefined) delete Bun.env.AI_SSH_HOST;
  else Bun.env.AI_SSH_HOST = value;
  try {
    run();
  } finally {
    if (previous === undefined) delete Bun.env.AI_SSH_HOST;
    else Bun.env.AI_SSH_HOST = previous;
  }
};

test("the SSH host is the alias from .env, with surrounding space trimmed", (): void => {
  withHost("  ai-b60  ", () => expect(sshHost()).toBe("ai-b60"));
});

test("a missing AI_SSH_HOST says which file to set it in", (): void => {
  let message = "";
  withHost(undefined, () => {
    try {
      sshHost();
    } catch (error) {
      message = (error as Error).message;
    }
  });
  expect(message).toContain("Set AI_SSH_HOST in the root .env");
});

test.each(["ai b60", "ai-b60 && rm -rf /", "ai-b60;id", "user@ai-b60", "ai-b60\nid"])(
  "an AI_SSH_HOST of %j never reaches ssh as a command line",
  (value: string): void => {
    let message = "";
    withHost(value, () => {
      try {
        sshHost();
      } catch (error) {
        message = (error as Error).message;
      }
    });
    expect(message).toContain("AI_SSH_HOST must be an SSH config alias");
  },
);

test("a successful remote result answers with what the command printed", (): void => {
  expect(requireSuccess("ai-b60", { code: 0, output: "strata 0.2.31", stdout: "strata 0.2.31" })).toBe("strata 0.2.31");
});

test("a failed remote result names the host, the exit code and the output", (): void => {
  let message = "";
  try {
    requireSuccess("ai-b60", { code: 7, output: "model running", stdout: "" });
  } catch (error) {
    message = (error as Error).message;
  }
  expect(message).toContain("ai-b60");
  expect(message).toContain("exit 7");
  expect(message).toContain("model running");
});