import "server-only";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { env } from "@/lib/env";

/**
 * The long-lived Claude token from signing in through Settings. It lives in the app's data folder
 * (git-ignored, owner-only), and only ever reaches the `claude` CLI, as CLAUDE_CODE_OAUTH_TOKEN.
 * A token set in the environment (.env.local) takes precedence.
 */
function tokenPath() {
  return path.join(/*turbopackIgnore: true*/ env.FDE_SIM_DATA_DIR, "state", "claude-oauth-token");
}

export function readStoredClaudeToken(): string | null {
  try {
    const token = readFileSync(tokenPath(), "utf8").trim();
    return token === "" ? null : token;
  } catch {
    return null;
  }
}

export async function storeClaudeToken(token: string): Promise<void> {
  await mkdir(path.dirname(tokenPath()), { recursive: true });
  await writeFile(tokenPath(), `${token}\n`, { mode: 0o600 });
}
