import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import type { Role } from "@/constants/roles";
import { ProviderError, type ProviderErrorKind } from "./errors";
import type { Adapter } from "./types";

const MAX_TOKENS: Record<Role, number> = {
  client: 4_096,
  assistant: 4_096,
  coach: 8_192,
  grader: 16_000,
  generator: 32_000,
};

export function classifyApiStatus(status: number | undefined): ProviderErrorKind {
  if (status === 401 || status === 403) return "invalid_key";
  if (status === 404) return "model_unavailable";
  if (status === 429) return "rate_limited";
  if (status === undefined || status >= 500) return "transient";
  return "unknown";
}

export function createAnthropicApiAdapter(apiKey: string): Adapter {
  const client = new Anthropic({ apiKey, maxRetries: 0 });
  return {
    id: "anthropic-api",
    async chat(request) {
      const started = Date.now();
      let message: Anthropic.Message;
      try {
        message = await client.messages.create(
          {
            model: request.model,
            max_tokens: MAX_TOKENS[request.role],
            system: request.system,
            messages: request.messages.map((m) => ({ role: m.role, content: m.content })),
            ...(request.jsonSchema || request.lowEffort
              ? {
                  output_config: {
                    ...(request.jsonSchema
                      ? {
                          format: {
                            type: "json_schema" as const,
                            schema: request.jsonSchema.schema,
                          },
                        }
                      : {}),
                    ...(request.lowEffort ? { effort: "low" as const } : {}),
                  },
                }
              : {}),
          },
          { timeout: request.timeoutMs }
        );
      } catch (error) {
        if (error instanceof Anthropic.APIConnectionTimeoutError) {
          throw new ProviderError(
            "anthropic-api",
            "timeout",
            `No reply within ${request.timeoutMs / 1000} s.`
          );
        }
        if (error instanceof Anthropic.APIError) {
          throw new ProviderError(
            "anthropic-api",
            classifyApiStatus(error.status),
            error.message.slice(0, 500)
          );
        }
        throw error;
      }

      const text = message.content
        .flatMap((block) => (block.type === "text" ? [block.text] : []))
        .join("");
      let json: unknown = null;
      if (request.jsonSchema) {
        try {
          json = JSON.parse(text);
        } catch {
          throw new ProviderError("anthropic-api", "malformed", "reply wasn't valid JSON");
        }
      }
      return {
        text,
        json,
        provider: "anthropic-api",
        modelUsed: message.model,
        usage: {
          inputTokens:
            message.usage.input_tokens +
            (message.usage.cache_creation_input_tokens ?? 0) +
            (message.usage.cache_read_input_tokens ?? 0),
          outputTokens: message.usage.output_tokens,
        },
        latencyMs: Date.now() - started,
      };
    },
  };
}
