import "server-only";
import { readStoredClaudeToken } from "@/lib/setup/claude-token";

const BASE_KEYS = ["PATH", "HOME", "USER", "LOGNAME", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "TZ"];

const LOGIN_KEYS = {
  claude: ["CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN"],
  codex: ["CODEX_HOME"],
} as const;

/** Never passed, so a CLI can't silently bill an API key instead of the subscription. */
export const BLOCKED_KEYS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "ANTHROPIC_BASE_URL",
  "OPENAI_API_KEY",
  "OPENAI_BASE_URL",
] as const;

/**
 * Builds a CLI child's environment from an allowlist instead of inheriting the server's.
 * Login variables go only to the CLI that uses them. `claude` also gets the token saved by
 * signing in through Settings, unless the environment already sets one.
 */
export function buildCliEnv(
  cli: "claude" | "codex",
  source: NodeJS.ProcessEnv = process.env,
  storedClaudeToken: string | null = source === process.env ? readStoredClaudeToken() : null
) {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value === undefined) continue;
    const allowed =
      BASE_KEYS.includes(key) ||
      key.startsWith("XDG_") ||
      (LOGIN_KEYS[cli] as readonly string[]).includes(key);
    if (allowed && !(BLOCKED_KEYS as readonly string[]).includes(key)) env[key] = value;
  }
  if (cli === "claude") {
    env.DISABLE_AUTOUPDATER = "1";
    if (!env.CLAUDE_CODE_OAUTH_TOKEN && storedClaudeToken)
      env.CLAUDE_CODE_OAUTH_TOKEN = storedClaudeToken;
  }
  return env;
}
