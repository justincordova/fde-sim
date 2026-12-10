import "server-only";
import { randomBytes } from "node:crypto";
import { constants } from "node:fs";
import { chmod, lstat, mkdir, open, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";

/**
 * Writes a file atomically: a temp file in the same folder, then rename. With `mode`, the file gets
 * exactly that mode, even when it replaces an existing file with a looser one.
 */
export async function writeFileAtomic(
  filePath: string,
  content: string | Buffer,
  options: { mode?: number } = {}
): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.${randomBytes(4).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, content, { mode: options.mode });
    if (options.mode !== undefined) await chmod(tmp, options.mode);
    await rename(tmp, filePath);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  await writeFileAtomic(filePath, `${JSON.stringify(data, null, 2)}\n`);
}

/** Throws unless the path is a regular file itself, not a symlink, folder or device. */
export async function assertRegularFile(filePath: string): Promise<void> {
  const stat = await lstat(filePath);
  if (!stat.isFile()) throw new Error(`${path.basename(filePath)} must be a regular file`);
}

/** Size caps for scenario files, far above any real one, so a junk file can't exhaust memory. */
export const MAX_JSON_FILE_BYTES = 5 * 1024 * 1024;
export const MAX_DATA_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Reads a regular file without following a symlink, even one swapped in after a check: the open
 * itself refuses links (O_NOFOLLOW), and the opened handle is checked. O_NONBLOCK keeps a FIFO
 * from hanging the open; it's then refused as not a regular file.
 */
export async function readRegularFile(filePath: string, maxBytes: number): Promise<string> {
  const name = path.basename(filePath);
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0);
  const handle = await open(filePath, flags).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ELOOP" || error.code === "EMLINK")
      throw new Error(`${name} must be a regular file`);
    throw error;
  });
  try {
    const stat = await handle.stat();
    if (!stat.isFile()) throw new Error(`${name} must be a regular file`);
    if (stat.size > maxBytes)
      throw new Error(`${name} is larger than ${Math.round(maxBytes / 1024 / 1024)} MB`);
    return await handle.readFile("utf8");
  } finally {
    await handle.close();
  }
}

/**
 * Reads JSON from a regular file, returning null when it doesn't exist. Symlinks are refused, so a
 * shared scenario folder can't point the app at other files. Other errors propagate.
 */
export async function readRegularJsonIfExists(
  filePath: string,
  maxBytes = MAX_JSON_FILE_BYTES
): Promise<unknown> {
  let raw: string;
  try {
    raw = await readRegularFile(filePath, maxBytes);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return JSON.parse(raw);
}

/** Reads JSON, returning null when the file doesn't exist. Other errors propagate. */
export async function readJsonIfExists(filePath: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
