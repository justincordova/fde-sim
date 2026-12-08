import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { DATA_FILE_RE, LIMITS, SCENARIO_ID_RE } from "../../shared/runner.ts";

export class ScenarioFileError extends Error {}

/**
 * Checks every path component below the scenarios root with lstat: each folder must be
 * a real folder and the leaf a regular file, never a symlink or device. The resolved real
 * path must also stay inside the scenario folder.
 */
async function assertSafePath(
  scenariosRoot: string,
  scenarioId: string,
  rel: string[],
  leaf: "file" | "dir"
) {
  if (!SCENARIO_ID_RE.test(scenarioId)) throw new ScenarioFileError("invalid scenario id");
  const parts = [scenarioId, ...rel];
  let current = scenariosRoot;
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i] as string;
    if (part === "" || part === "." || part === ".." || part.includes("/")) {
      throw new ScenarioFileError(`invalid path component: ${part}`);
    }
    current = path.join(current, part);
    let stats: Awaited<ReturnType<typeof lstat>>;
    try {
      stats = await lstat(current);
    } catch {
      throw new ScenarioFileError(`missing: ${parts.slice(0, i + 1).join("/")}`);
    }
    const isLeaf = i === parts.length - 1;
    if (stats.isSymbolicLink()) {
      throw new ScenarioFileError(`symlinks are not allowed: ${parts.slice(0, i + 1).join("/")}`);
    }
    const wantFile = isLeaf && leaf === "file";
    if (wantFile ? !stats.isFile() : !stats.isDirectory()) {
      throw new ScenarioFileError(
        `${parts.slice(0, i + 1).join("/")} must be a ${wantFile ? "regular file" : "folder"}`
      );
    }
  }
  const scenarioReal = await realpath(path.join(scenariosRoot, scenarioId));
  const targetReal = await realpath(current);
  if (targetReal !== scenarioReal && !targetReal.startsWith(scenarioReal + path.sep)) {
    throw new ScenarioFileError("path resolves outside the scenario folder");
  }
  return current;
}

/** Reads a regular file without following symlinks. */
async function readNoFollow(filePath: string, maxBytes: number): Promise<Buffer> {
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = await handle.stat();
    if (!stats.isFile())
      throw new ScenarioFileError(`${path.basename(filePath)} is not a regular file`);
    if (stats.size > maxBytes)
      throw new ScenarioFileError(`${path.basename(filePath)} is too large`);
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}

export async function readScenarioFile(
  scenariosRoot: string,
  scenarioId: string,
  name: string
): Promise<Buffer> {
  const filePath = await assertSafePath(scenariosRoot, scenarioId, [name], "file");
  return readNoFollow(filePath, LIMITS.maxScenarioDataBytes);
}

/** Reads every `data/*.csv` of a scenario. Other entries in `data/` are rejected if they look like CSVs but aren't regular files. */
export async function readScenarioData(
  scenariosRoot: string,
  scenarioId: string
): Promise<Array<{ name: string; content: Buffer }>> {
  const dataDir = await assertSafePath(scenariosRoot, scenarioId, ["data"], "dir");
  const entries = await readdir(dataDir);
  const files: Array<{ name: string; content: Buffer }> = [];
  let total = 0;
  for (const name of entries.sort()) {
    if (!name.endsWith(".csv")) continue;
    if (!DATA_FILE_RE.test(name)) throw new ScenarioFileError(`invalid data file name: ${name}`);
    const filePath = await assertSafePath(scenariosRoot, scenarioId, ["data", name], "file");
    const content = await readNoFollow(filePath, LIMITS.maxScenarioDataBytes);
    total += content.length;
    if (total > LIMITS.maxScenarioDataBytes)
      throw new ScenarioFileError("scenario data is too large");
    files.push({ name, content });
  }
  if (files.length === 0) throw new ScenarioFileError("scenario has no data/*.csv files");
  return files;
}

/** Hidden-fact ids from scenario.json, used to validate `naiveFactId`. */
export async function readHiddenFactIds(
  scenariosRoot: string,
  scenarioId: string
): Promise<string[]> {
  const raw = await readScenarioFile(scenariosRoot, scenarioId, "scenario.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new ScenarioFileError("scenario.json is not valid JSON");
  }
  const facts = (parsed as { hiddenFacts?: unknown }).hiddenFacts;
  if (!Array.isArray(facts)) throw new ScenarioFileError("scenario.json has no hiddenFacts list");
  return facts
    .map((f) => (typeof f === "object" && f !== null ? (f as { id?: unknown }).id : undefined))
    .filter((id): id is string => typeof id === "string");
}
