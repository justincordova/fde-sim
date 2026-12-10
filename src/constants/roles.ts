export const ROLES = ["client", "assistant", "coach", "grader", "generator"] as const;
export type Role = (typeof ROLES)[number];

export const PROVIDERS = ["claude-cli", "codex-cli", "anthropic-api", "openai-api"] as const;
export type ProviderId = (typeof PROVIDERS)[number];

/** First-run auto-configuration tries providers in this order. */
export const PROVIDER_PREFERENCE: readonly ProviderId[] = PROVIDERS;

export const ROLE_LABELS: Record<Role, { name: string; job: string }> = {
  client: {
    name: "Client",
    job: "Plays the client. Answers questions and reveals facts you earn.",
  },
  assistant: { name: "Data assistant", job: "Writes pandas to count and check the data." },
  coach: { name: "Coach", job: "Helps you build the Part 2 tool." },
  grader: { name: "Grader", job: "Reviews your session against the rubric." },
  generator: { name: "Scenario generator", job: "Writes new full-length assessment scenarios." },
};

export const PROVIDER_LABELS: Record<ProviderId, string> = {
  "claude-cli": "Claude subscription (Claude Code)",
  "codex-cli": "ChatGPT subscription (Codex)",
  "anthropic-api": "Anthropic API key",
  "openai-api": "OpenAI API key",
};

// Fable is never a default: in `-p` mode a subscription can bill usage credits without asking.
export const DEFAULT_MODELS: Record<ProviderId, Record<Role, string>> = {
  "claude-cli": {
    client: "haiku",
    assistant: "haiku",
    coach: "sonnet",
    grader: "opus",
    generator: "opus",
  },
  "codex-cli": {
    client: "gpt-6-luna",
    assistant: "gpt-6-luna",
    coach: "gpt-6.2-sol",
    grader: "gpt-6.2-astra",
    generator: "gpt-6.2-astra",
  },
  "anthropic-api": {
    client: "claude-haiku-5-5",
    assistant: "claude-haiku-5-5",
    coach: "claude-sonnet-5-5",
    grader: "claude-opus-5-5",
    generator: "claude-opus-5-5",
  },
  "openai-api": {
    client: "gpt-6-luna",
    assistant: "gpt-6-luna",
    coach: "gpt-6.2-sol",
    grader: "gpt-6.2-astra",
    generator: "gpt-6.2-astra",
  },
};

export const ROLE_TIMEOUT_MS: Record<Role, number> = {
  client: 45_000,
  assistant: 45_000,
  coach: 90_000,
  grader: 300_000,
  generator: 900_000,
};

/** Versions the CLI adapters were tested against. Older versions get a setup-check note. */
export const TESTED_CLI_VERSIONS = { claude: "2.1.310", codex: "0.139.0" } as const;
