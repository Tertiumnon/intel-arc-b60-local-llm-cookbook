#!/usr/bin/env bun
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createInterface } from "node:readline";
import { imageStyleNames } from "../image--generate/image--generate.styles";

const main = async (): Promise<void> => {
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== "--list")) throw new Error("Run bun run switch:image [--list]");
  process.stdout.write(`${imageStyleNames.map((name, index) => `  ${index + 1}. ${name}`).join("\n")}\n`);
  if (process.argv[2] === "--list") return;
  const input = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await new Promise<string>((resolve) => input.question("Choose a number: ", resolve));
  input.close();
  if (!/^\d+$/.test(answer.trim()) || Number(answer) < 1 || Number(answer) > imageStyleNames.length) throw new Error("Choose a listed image style number");
  const style = imageStyleNames[Number(answer) - 1];
  const directory = path.resolve(import.meta.dir, "../../data");
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, "image-style.json"), `${JSON.stringify({ style }, null, 2)}\n`);
  process.stdout.write(`Selected ${style}. Run bun run image:start before bun run image.\n`);
};

await main().catch((error: Error) => {
  process.stderr.write(`Image selection failed: ${error.message}\n`);
  process.exitCode = 1;
});
