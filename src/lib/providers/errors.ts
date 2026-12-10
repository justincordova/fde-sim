import "server-only";
import type { ProviderId } from "@/constants/roles";

export type ProviderErrorKind =
  | "not_installed"
  | "not_logged_in"
  | "model_unavailable"
  | "rate_limited"
  | "timeout"
  | "malformed"
  | "invalid_key"
  | "tool_used"
  | "blocked"
  | "transient"
  | "unknown";

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly provider: ProviderId | "fake";
  readonly detail: string;

  constructor(provider: ProviderId | "fake", kind: ProviderErrorKind, detail: string) {
    super(fixItMessage(provider, kind, detail));
    this.name = "ProviderError";
    this.provider = provider;
    this.kind = kind;
    this.detail = detail;
  }

  /** Transient failures and malformed output each get one retry. */
  get retryable(): boolean {
    return this.kind === "transient" || this.kind === "malformed" || this.kind === "tool_used";
  }
}

const LOGIN_STEP: Record<ProviderId, string> = {
  "claude-cli":
    "Use Sign in next to Claude Code CLI in Settings, or run `docker compose exec -it app fde-sim-login claude` (in dev mode, run `claude` and log in).",
  "codex-cli":
    "Use Sign in next to Codex CLI in Settings, or run `docker compose exec -it app fde-sim-login codex` (in dev mode, run `codex login`).",
  "anthropic-api": "Check ANTHROPIC_API_KEY in .env.local, then run `docker compose up -d`.",
  "openai-api": "Check OPENAI_API_KEY in .env.local, then run `docker compose up -d`.",
};

function fixItMessage(provider: ProviderId | "fake", kind: ProviderErrorKind, detail: string) {
  if (provider === "fake")
    return detail.startsWith("Demo mode") ? detail : `fake provider: ${kind}: ${detail}`;
  switch (kind) {
    case "not_installed":
      return `The ${provider === "claude-cli" ? "claude" : "codex"} CLI isn't installed.`;
    case "not_logged_in":
      return `Not logged in, or the login expired. ${LOGIN_STEP[provider]}`;
    case "invalid_key":
      return `The API key was rejected. ${LOGIN_STEP[provider]}`;
    case "model_unavailable":
      return provider === "claude-cli"
        ? `That model isn't available on your plan. Pick another in Settings (check \`/model\` in claude). ${detail}`
        : `That model isn't available. Pick another in Settings. ${detail}`;
    case "rate_limited":
      return `Usage or rate limit reached. Wait and try again, or pick another provider in Settings. ${detail}`;
    case "timeout":
      return `The AI call timed out. ${detail}`;
    case "malformed":
      return `The AI returned output that couldn't be read, twice. ${detail}`;
    case "tool_used":
      return "Codex tried to use a tool, so its reply was discarded. Try again, or use claude-cli.";
    case "blocked":
      return `codex-cli is blocked: ${detail}`;
    case "transient":
      return `The AI provider had a temporary error. ${detail}`;
    default:
      return detail;
  }
}

/** Sorts a CLI's error text (and HTTP status, when known) into an error kind. */
export function classifyCliError(text: string, httpStatus?: number | null): ProviderErrorKind {
  const t = text.toLowerCase();
  if (
    httpStatus === 401 ||
    /not logged in|please run \/login|\/login|log ?in again|sign in again|could not be refreshed|oauth|token (has )?expired|authentication|unauthorized|invalid bearer/.test(
      t
    )
  ) {
    return "not_logged_in";
  }
  if (
    httpStatus === 404 ||
    /issue with the selected model|model .*(not found|not supported|does not exist|unavailable)|unsupported model|do(es)? not have access to (the )?model|unrecognized_model/.test(
      t
    )
  ) {
    return "model_unavailable";
  }
  if (
    httpStatus === 429 ||
    /usage limit|rate limit|limit reached|quota|too many requests/.test(t)
  ) {
    return "rate_limited";
  }
  if (
    (httpStatus !== undefined && httpStatus !== null && httpStatus >= 500) ||
    /overloaded|internal server error|bad gateway|service unavailable|econnreset|socket hang up|network error|stream disconnected/.test(
      t
    )
  ) {
    return "transient";
  }
  return "unknown";
}
