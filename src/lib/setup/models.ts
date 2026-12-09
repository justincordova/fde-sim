import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { DEFAULT_MODELS, type ProviderId } from "@/constants/roles";
import { env } from "@/lib/env";
import { childLogger } from "@/lib/logger";

const log = childLogger("setup-models");

export interface ModelOption {
  id: string;
  label: string;
  note: string | null;
}

export interface ModelList {
  models: ModelOption[];
  /** True when the list came from the provider just now, not the built-in defaults. */
  live: boolean;
}

/** The CLIs take aliases that always point at the current model of each tier. */
const CLAUDE_ALIASES: ModelOption[] = [
  { id: "haiku", label: "Haiku", note: "Fastest. Good for the client and the assistant." },
  { id: "sonnet", label: "Sonnet", note: "Balanced. Good for the coach." },
  { id: "opus", label: "Opus", note: "Strongest. Good for grading and generating." },
];

function defaults(provider: ProviderId): ModelOption[] {
  const ids = [...new Set(Object.values(DEFAULT_MODELS[provider]))];
  return ids.map((id) => ({ id, label: id, note: null }));
}

const CACHE_MS = 10 * 60_000;
const cache = new Map<ProviderId, { at: number; list: ModelList }>();

async function liveModels(provider: "anthropic-api" | "openai-api"): Promise<ModelOption[] | null> {
  if (provider === "anthropic-api") {
    if (!env.ANTHROPIC_API_KEY) return null;
    const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 0, timeout: 10_000 });
    const page = await client.models.list({ limit: 100 });
    return page.data.map((m) => ({ id: m.id, label: m.display_name, note: null }));
  }
  if (!env.OPENAI_API_KEY) return null;
  const client = new OpenAI({ apiKey: env.OPENAI_API_KEY, maxRetries: 0, timeout: 10_000 });
  const page = await client.models.list();
  return page.data
    .map((m) => m.id)
    .filter(
      (id) => /^(gpt|o\d)/.test(id) && !/(audio|realtime|tts|transcribe|image|search)/.test(id)
    )
    .sort((a, b) => b.localeCompare(a))
    .map((id) => ({ id, label: id, note: null }));
}

/**
 * Models to offer for a provider. API providers list what the key can use (cached for a few
 * minutes); the CLIs offer their tier aliases or the defaults. Any other name can still be typed.
 */
export async function listModels(provider: ProviderId): Promise<ModelList> {
  if (provider === "claude-cli") return { models: CLAUDE_ALIASES, live: false };
  if (provider === "codex-cli") return { models: defaults(provider), live: false };
  const cached = cache.get(provider);
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.list;
  let list: ModelList = { models: defaults(provider), live: false };
  try {
    const live = await liveModels(provider);
    if (live && live.length > 0) list = { models: live, live: true };
  } catch (error) {
    log.warn({ err: error, provider }, "couldn't list models; using the defaults");
  }
  cache.set(provider, { at: Date.now(), list });
  return list;
}
