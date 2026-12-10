/**
 * Reads what the official CLIs print during sign-in. Kept free of Node APIs so it's unit-tested
 * against captured output.
 */

/** Removes terminal escape sequences (colors, cursor moves, hyperlinks) and carriage returns. */
export function stripTerminal(text: string): string {
  return (
    text
      // OSC sequences, e.g. hyperlinks: ESC ] ... BEL  or  ESC ] ... ESC \
      // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escapes are control characters
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
      // CSI sequences, e.g. colors and cursor movement
      // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escapes are control characters
      .replace(/\x1b\[[0-9;?<>=]*[ -/]*[@-~]/g, "")
      // biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escapes are control characters
      .replace(/\x1b[()][0-9A-Za-z]|\x1b[=>78]/g, "")
      .replace(/\r/g, "")
  );
}

/** `codex login --device-auth`: the page to open and the one-time code to enter there. */
export function parseCodexDevice(raw: string): { url: string; code: string } | null {
  const text = stripTerminal(raw);
  const url = text.match(/https:\/\/auth\.openai\.com\/[^\s]+/)?.[0];
  const code = text.match(/\b[A-Z0-9]{4,5}-[A-Z0-9]{4,6}\b/)?.[0];
  return url && code ? { url, code } : null;
}

/**
 * `claude setup-token`: the sign-in page. The URL is read from the raw output, where the CLI's
 * hyperlink escape holds it whole, before line wrapping could split the printed copy.
 */
export function parseClaudeUrl(raw: string): string | null {
  return (
    raw.match(
      // biome-ignore lint/suspicious/noControlCharactersInRegex: the URL ends at a terminal escape
      /https:\/\/claude\.(?:com|ai)\/[^\s\x07\x1b"'<>]+oauth\/authorize\?[^\s\x07\x1b"'<>]+/
    )?.[0] ?? null
  );
}

/** The long-lived token `claude setup-token` prints once the code is accepted. */
export function parseClaudeToken(raw: string): string | null {
  return stripTerminal(raw).match(/\bsk-ant-oat\d*-[A-Za-z0-9_-]{20,}/)?.[0] ?? null;
}

/** Hides anything shaped like a Claude token, in case a CLI version prints one we don't parse. */
export function redactTokens(text: string): string {
  return text.replace(/sk-ant-[A-Za-z0-9_-]{10,}/g, "[redacted]");
}

/** The last few meaningful lines, for an error message, with any token-shaped text hidden. */
export function tail(raw: string, lines = 4): string {
  return redactTokens(stripTerminal(raw))
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(-lines)
    .join(" ");
}
