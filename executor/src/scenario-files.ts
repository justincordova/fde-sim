import { constants } from "node:fs";
import { lstat, open, readdir, readlink, realpath, stat } from "node:fs/promises";
import path from "node:path";
import { DATA_FILE_RE, LIMITS, SCENARIO_ID_RE } from "../../shared/runner.ts";

export class ScenarioFileError extends Error {}

/**
 * The root holding a scenario: the first whose `<root>/<id>` is a real folder (not a symlink).
 * Roots are in priority order (the repo's scenarios, then scenarios.local), matching the app.
 * Falls back to the first root, so a missing scenario reports a normal "missing" error.
 */
export async function resolveScenarioRoot(roots: string[], scenarioId: string): Promise<string> {
  if (!SCENARIO_ID_RE.test(scenarioId)) throw new ScenarioFileError("invalid scenario id");
  for (const root of roots) {
    try {
      if ((await lstat(path.join(root, scenarioId))).isDirectory()) return root;
    } catch {
      // Not in this root (or the root doesn't exist): try the next one.
    }
  }
  const first = roots[0];
  if (first === undefined) throw new ScenarioFileError("no scenario folders are configured");
  return first;
}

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
  if (!isInside(targetReal, scenarioReal)) {
    throw new ScenarioFileError("path resolves outside the scenario folder");
  }
  return { path: current, scenarioReal };
}

function isInside(target: string, root: string) {
  return target === root || target.startsWith(root + path.sep);
}

/**
 * Reads a regular file without following symlinks. O_NOFOLLOW only covers the last path
 * component, so after opening, the file actually opened is checked to still be inside the
 * scenario folder: through /proc/self/fd on Linux (where the executor runs), else by
 * comparing it with the checked path's inode.
 */
async function readNoFollow(
  safe: { path: string; scenarioReal: string },
  maxBytes: number
): Promise<Buffer> {
  const filePath = safe.path;
  const handle = await open(filePath, constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const stats = await handle.stat();
    let opened: string | null = null;
    try {
      opened = await readlink(`/proc/self/fd/${handle.fd}`);
    } catch {
      opened = null;
    }
    if (opened !== null) {
      if (!isInside(opened, safe.scenarioReal))
        throw new ScenarioFileError("path resolves outside the scenario folder");
    } else {
      const now = await stat(await realpath(filePath));
      if (
        now.ino !== stats.ino ||
        now.dev !== stats.dev ||
        !isInside(await realpath(filePath), safe.scenarioReal)
      )
        throw new ScenarioFileError("scenario file changed while it was being read");
    }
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
  const safe = await assertSafePath(scenariosRoot, scenarioId, [name], "file");
  return readNoFollow(safe, LIMITS.maxScenarioDataBytes);
}

/** Reads every `data/*.csv` of a scenario. Other entries in `data/` are rejected if they look like CSVs but aren't regular files. */
export async function readScenarioData(
  scenariosRoot: string,
  scenarioId: string
): Promise<Array<{ name: string; content: Buffer }>> {
  const dataDir = await assertSafePath(scenariosRoot, scenarioId, ["data"], "dir");
  const entries = await readdir(dataDir.path);
  const files: Array<{ name: string; content: Buffer }> = [];
  let total = 0;
  for (const name of entries.sort()) {
    if (!name.endsWith(".csv")) continue;
    if (!DATA_FILE_RE.test(name)) throw new ScenarioFileError(`invalid data file name: ${name}`);
    const safe = await assertSafePath(scenariosRoot, scenarioId, ["data", name], "file");
    const content = await readNoFollow(safe, LIMITS.maxScenarioDataBytes);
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

const PY_NAME_RE = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const FILE_NAME_RE = /^[a-z0-9][a-z0-9_]{0,63}$/;
const ROW_ID_MAX = 200;

export interface ToolCaseSpec {
  name: string;
  args: Record<string, { file: string; rows: string[] | "all" }>;
}

export interface ToolCases {
  function: string;
  cases: ToolCaseSpec[];
}

function asRecord(value: unknown, what: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    throw new ScenarioFileError(`scenario.json: ${what} must be an object`);
  return value as Record<string, unknown>;
}

/**
 * The tool's test cases from scenario.json, as the runner takes them: each param resolved to
 * its data file and row selection. The app validates the full schema; this re-checks only what
 * the runner relies on, so a broken file can't stage anything odd.
 */
export async function readToolCases(
  scenariosRoot: string,
  scenarioId: string,
  which: "sample" | "hidden" | "all"
): Promise<ToolCases> {
  const raw = await readScenarioFile(scenariosRoot, scenarioId, "scenario.json");
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw.toString("utf8"));
  } catch {
    throw new ScenarioFileError("scenario.json is not valid JSON");
  }
  const tool = asRecord(asRecord(parsed, "root").tool, "tool");
  if (typeof tool.name !== "string" || !PY_NAME_RE.test(tool.name))
    throw new ScenarioFileError("scenario.json: tool.name must be a Python name");
  if (!Array.isArray(tool.params) || !Array.isArray(tool.cases))
    throw new ScenarioFileError("scenario.json: tool needs params and cases lists");
  const files = new Map<string, string>();
  for (const p of tool.params) {
    const param = asRecord(p, "tool.params[]");
    if (typeof param.name !== "string" || !PY_NAME_RE.test(param.name))
      throw new ScenarioFileError("scenario.json: tool param names must be Python names");
    if (typeof param.file !== "string" || !FILE_NAME_RE.test(param.file))
      throw new ScenarioFileError(`scenario.json: tool param ${param.name} has an invalid file`);
    files.set(param.name, param.file);
  }
  const cases: ToolCaseSpec[] = [];
  for (const c of tool.cases) {
    const item = asRecord(c, "tool.cases[]");
    const sample = item.sample === true;
    if (which === "sample" && !sample) continue;
    if (which === "hidden" && sample) continue;
    if (typeof item.name !== "string" || !PY_NAME_RE.test(item.name))
      throw new ScenarioFileError("scenario.json: tool case names must be Python names");
    const rows = asRecord(item.rows, `tool case ${item.name} rows`);
    const args: ToolCaseSpec["args"] = {};
    for (const [param, file] of files) {
      const pick = rows[param];
      const valid =
        pick === "all" ||
        (Array.isArray(pick) &&
          pick.length <= ROW_ID_MAX &&
          pick.every((id) => typeof id === "string" && id.length <= 200));
      if (!valid)
        throw new ScenarioFileError(
          `scenario.json: tool case ${item.name} needs rows for ${param}: a list of ids or "all"`
        );
      args[param] = { file, rows: pick as string[] | "all" };
    }
    cases.push({ name: item.name, args });
  }
  return { function: tool.name, cases };
}
