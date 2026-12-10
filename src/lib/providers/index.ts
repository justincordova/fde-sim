import "server-only";
import type { z } from "zod/v4";
import { type ProviderId, ROLE_TIMEOUT_MS, type Role } from "@/constants/roles";
import type { RoleAssignment } from "@/lib/config/schema";
import { ConfigError, loadRoleConfig } from "@/lib/config/store";
import { env } from "@/lib/env";
import { childLogger } from "@/lib/logger";
import { isDemoMode } from "@/lib/setup/demo-mode";
import { createAnthropicApiAdapter } from "./anthropic-api";
import { createClaudeCliAdapter } from "./claude-cli";
import { createCodexCliAdapter } from "./codex-cli";
import { getCodexVerification } from "./codex-verify";
import { createDemoAdapter, DEMO_MODEL } from "./demo";
import { ProviderError } from "./errors";
import { toStrictJsonSchema } from "./json-schema";
import { createOpenAiApiAdapter } from "./openai-api";
import type { Adapter, ChatMessage, ChatResult } from "./types";

export { ProviderError } from "./errors";
export type { ChatMessage, ChatResult } from "./types";

const log = childLogger("providers");

type AdapterFactory = (provider: ProviderId) => Adapter;

const store = globalThis as unknown as {
  fdeSimAdapters?: Map<string, Adapter>;
  fdeSimAdapterOverride?: AdapterFactory | null;
};

/** Tests route every provider to a fake adapter. */
export function setAdapterOverride(factory: AdapterFactory | null) {
  store.fdeSimAdapterOverride = factory;
}

function createAdapter(provider: ProviderId): Adapter {
  switch (provider) {
    case "claude-cli":
      return createClaudeCliAdapter();
    case "codex-cli":
      return createCodexCliAdapter("codex", async () => {
        const verification = await getCodexVerification();
        return verification.ok ? null : verification.problems.join("; ");
      });
    case "anthropic-api":
      if (!env.ANTHROPIC_API_KEY)
        throw new ProviderError(provider, "invalid_key", "ANTHROPIC_API_KEY isn't set");
      return createAnthropicApiAdapter(env.ANTHROPIC_API_KEY);
    case "openai-api":
      if (!env.OPENAI_API_KEY)
        throw new ProviderError(provider, "invalid_key", "OPENAI_API_KEY isn't set");
      return createOpenAiApiAdapter(env.OPENAI_API_KEY);
  }
}

function getAdapter(provider: ProviderId): Adapter {
  if (store.fdeSimAdapterOverride) return store.fdeSimAdapterOverride(provider);
  // Not cached: it holds no state, and a cached copy would outlive dev hot reloads.
  if (isDemoMode()) return createDemoAdapter();
  store.fdeSimAdapters ??= new Map();
  let adapter = store.fdeSimAdapters.get(provider);
  if (!adapter) {
    adapter = createAdapter(provider);
    store.fdeSimAdapters.set(provider, adapter);
  }
  return adapter;
}

export async function getRoleAssignment(role: Role): Promise<RoleAssignment> {
  const config = await loadRoleConfig();
  if (!config && isDemoMode() && !store.fdeSimAdapterOverride) {
    return { provider: "claude-cli", model: DEMO_MODEL };
  }
  if (!config) {
    throw new ConfigError("No AI provider is configured yet. Open Settings to set one up.");
  }
  return config.roles[role];
}

export interface ChatInput {
  role: Role;
  system: string;
  messages: ChatMessage[];
  lowEffort?: boolean;
  /** Overrides the configured provider and model (Settings test buttons). */
  assignment?: RoleAssignment;
}

async function withRetry<T>(label: string, attempt: () => Promise<T>): Promise<T> {
  try {
    return await attempt();
  } catch (error) {
    if (!(error instanceof ProviderError) || !error.retryable) throw error;
    log.warn({ kind: error.kind, label }, "AI call failed, retrying once");
    return attempt();
  }
}

/** A plain-text call. Transient errors are retried once. */
export async function chat(input: ChatInput): Promise<ChatResult> {
  const assignment = input.assignment ?? (await getRoleAssignment(input.role));
  const adapter = getAdapter(assignment.provider);
  return withRetry(input.role, () =>
    adapter.chat({
      role: input.role,
      system: input.system,
      messages: input.messages,
      model: assignment.model,
      timeoutMs: ROLE_TIMEOUT_MS[input.role],
      lowEffort: input.lowEffort,
    })
  );
}

/**
 * A structured call. The Zod schema becomes a strict JSON schema for the provider, and the
 * reply is validated with it. Transient errors and malformed output are each retried once.
 */
export async function chatJson<S extends z.ZodType>(
  input: ChatInput,
  schemaName: string,
  schema: S
): Promise<{ data: z.infer<S>; result: ChatResult }> {
  const assignment = input.assignment ?? (await getRoleAssignment(input.role));
  const adapter = getAdapter(assignment.provider);
  const jsonSchema = { name: schemaName, schema: toStrictJsonSchema(schema) };
  return withRetry(input.role, async () => {
    const result = await adapter.chat({
      role: input.role,
      system: input.system,
      messages: input.messages,
      model: assignment.model,
      timeoutMs: ROLE_TIMEOUT_MS[input.role],
      lowEffort: input.lowEffort,
      jsonSchema,
    });
    const parsed = schema.safeParse(result.json);
    if (!parsed.success) {
      throw new ProviderError(
        adapter.id,
        "malformed",
        `reply didn't match the ${schemaName} format: ${parsed.error.issues[0]?.message ?? ""}`
      );
    }
    return { data: parsed.data, result };
  });
}
