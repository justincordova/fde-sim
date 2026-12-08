import "server-only";
import type { ProviderId, Role } from "@/constants/roles";

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface JsonSchemaSpec {
  /** a-z, A-Z, 0-9, underscores and dashes; at most 64 characters (OpenAI's rule). */
  name: string;
  schema: Record<string, unknown>;
}

export interface ChatRequest {
  role: Role;
  system: string;
  messages: ChatMessage[];
  model: string;
  jsonSchema?: JsonSchemaSpec;
  timeoutMs: number;
  /** Low effort/reasoning, where the provider supports it. */
  lowEffort?: boolean;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface ChatResult {
  text: string;
  /** Parsed structured output when a jsonSchema was requested, else null. */
  json: unknown;
  provider: ProviderId | "fake";
  modelUsed: string;
  usage: TokenUsage | null;
  latencyMs: number;
}

export interface Adapter {
  readonly id: ProviderId | "fake";
  chat(request: ChatRequest): Promise<ChatResult>;
}
