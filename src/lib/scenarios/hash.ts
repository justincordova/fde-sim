import { createHash } from "node:crypto";
import { lstat, readdir, readFile } from "node:fs/promises";
import path from "node:path";

export const HASHED_FILES = [
  "scenario.json",
  "generate_data.py",
  "solution.py",
  "solution_tool.py",
  "answer_key.json",
] as const;

const MAX_HASHED_FILE_BYTES = 20 * 1024 * 1024;

/** The fixed, sorted list of files a scenario's content hash covers. Other files are ignored. */
export async function hashedFileList(scenarioDir: string): Promise<string[]> {
  let dataFiles: string[] = [];
  try {
    dataFiles = (await readdir(path.join(scenarioDir, "data")))
      .filter((name) => name.endsWith(".csv"))
      .map((name) => `data/${name}`);
  } catch {
    dataFiles = [];
  }
  return [...HASHED_FILES, ...dataFiles].sort();
}

/** SHA-256 over the fixed file list, with line endings normalized to LF. */
export async function contentHash(scenarioDir: string): Promise<string> {
  const hash = createHash("sha256");
  for (const rel of await hashedFileList(scenarioDir)) {
    let content: string;
    try {
      // Links and oversized files are never read (loading refuses them anyway).
      const stat = await lstat(path.join(scenarioDir, rel));
      if (!stat.isFile() || stat.size > MAX_HASHED_FILE_BYTES) content = "\u0000unreadable";
      else content = (await readFile(path.join(scenarioDir, rel), "utf8")).replace(/\r\n?/g, "\n");
    } catch {
      content = "\u0000missing";
    }
    hash.update(rel).update("\u0000").update(content).update("\u0000");
  }
  return hash.digest("hex");
}

/** A hash of just the authored inputs, which rebuild mode never rewrites. */
export async function inputsHash(scenarioDir: string): Promise<string> {
  const hash = createHash("sha256");
  for (const rel of ["generate_data.py", "scenario.json", "solution.py", "solution_tool.py"]) {
    let content: string;
    try {
      content = (
        await readFile(path.join(/*turbopackIgnore: true*/ scenarioDir, rel), "utf8")
      ).replace(/\r\n?/g, "\n");
    } catch {
      content = "\u0000missing";
    }
    hash.update(rel).update("\u0000").update(content).update("\u0000");
  }
  return hash.digest("hex");
}
