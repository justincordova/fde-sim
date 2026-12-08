import "server-only";
import OpenAI from "openai";
import { classifyApiStatus } from "./anthropic-api";
import { ProviderError } from "./errors";
import type { Adapter } from "./types";

export function createOpenAiApiAdapter(apiKey: string): Adapter {
  const client = new OpenAI({ apiKey, maxRetries: 0 });
  return {
    id: "openai-api",
    async chat(request) {
      const started = Date.now();
      let response: OpenAI.Responses.Response;
      try {
        response = await client.responses.create(
          {
            model: request.model,
            instructions: request.system,
            input: request.messages.map((m) => ({ role: m.role, content: m.content })),
            store: false,
            ...(request.jsonSchema
              ? {
                  text: {
                    format: {
                      type: "json_schema" as const,
                      name: request.jsonSchema.name,
                      schema: request.jsonSchema.schema,
                      strict: true,
                    },
                  },
                }
              : {}),
            ...(request.lowEffort ? { reasoning: { effort: "low" as const } } : {}),
          },
          { timeout: request.timeoutMs }
        );
      } catch (error) {
        if (error instanceof OpenAI.APIConnectionTimeoutError) {
          throw new ProviderError(
            "openai-api",
            "timeout",
            `No reply within ${request.timeoutMs / 1000} s.`
          );
        }
        if (error instanceof OpenAI.APIError) {
          throw new ProviderError(
            "openai-api",
            classifyApiStatus(error.status),
            error.message.slice(0, 500)
          );
        }
        throw error;
      }

      const text = response.output_text;
      let json: unknown = null;
      if (request.jsonSchema) {
        try {
          json = JSON.parse(text);
        } catch {
          throw new ProviderError("openai-api", "malformed", "reply wasn't valid JSON");
        }
      }
      return {
        text,
        json,
        provider: "openai-api",
        modelUsed: response.model,
        usage: response.usage
          ? { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens }
          : null,
        latencyMs: Date.now() - started,
      };
    },
  };
}
