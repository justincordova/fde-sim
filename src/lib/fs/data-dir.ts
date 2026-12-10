import "server-only";
import { chmod, mkdir } from "node:fs/promises";
import { env } from "@/lib/env";
import { childLogger } from "@/lib/logger";

const log = childLogger("data-dir");

/**
 * Makes the data folder private to the user running the app (0700), so other local users can't
 * read sessions, chats or grades, whatever mode the files inside were written with.
 */
export async function privatizeDataDir(dir = env.FDE_SIM_DATA_DIR): Promise<void> {
  try {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    await chmod(dir, 0o700);
  } catch (error) {
    log.warn({ err: error, dir }, "couldn't make the data folder private (0700)");
  }
}
