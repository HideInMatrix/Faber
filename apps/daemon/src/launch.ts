import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isSea } from "node:sea";
import { createRequire } from "node:module";

// Resolve both child modes relative to this file beside main, including dev and packaged builds.
export function daemonEntryArgs(): string[] {
  const source = fileURLToPath(import.meta.url);
  const entry = source.endsWith(".cjs") ? source : join(dirname(source), source.endsWith(".ts") ? "main.ts" : "main.js");
  return isSea() ? [] : [...(entry.endsWith(".ts") ? ["--import", createRequire(import.meta.url).resolve("tsx")] : []), entry];
}
