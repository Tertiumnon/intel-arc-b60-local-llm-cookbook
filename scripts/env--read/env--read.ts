#!/usr/bin/env bun

/**
 * env--read.ts
 * The one way a command reads a value that has to be there. AGENTS.md: no fallback for a missing
 * env - fail fast, and the error says how to fix it, so every command reports the same way.
 */
export const required = (name: string): string => {
  const value = Bun.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in the root .env (copy .env.example to .env)`);
  return value;
};
