import "server-only";
import { randomBytes } from "node:crypto";
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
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

/**
 * Reads JSON from a regular file, returning null when it doesn't exist. Symlinks are refused, so a
 * shared scenario folder can't point the app at other files. Other errors propagate.
 */
export async function readRegularJsonIfExists(filePath: string): Promise<unknown> {
  try {
    await assertRegularFile(filePath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
  return readJsonIfExists(filePath);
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
