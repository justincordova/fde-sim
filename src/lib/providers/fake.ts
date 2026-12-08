import "server-only";
import { ProviderError } from "./errors";
import type { Adapter, ChatRequest, ChatResult } from "./types";

export type FakeStep =
  | { text: string; json?: unknown; modelUsed?: string }
  | { error: ProviderError }
  | ((request: ChatRequest) => { text: string; json?: unknown } | ProviderError);

/** A scripted adapter for tests. Each call consumes the next step and records the request. */
export function createFakeAdapter(steps: FakeStep[]) {
  const queue = [...steps];
  const calls: ChatRequest[] = [];
  const adapter: Adapter = {
    id: "fake",
    async chat(request): Promise<ChatResult> {
      calls.push(request);
      const step = queue.shift();
      if (!step)
        throw new ProviderError("fake", "unknown", `no scripted reply for call ${calls.length}`);
      const outcome = typeof step === "function" ? step(request) : step;
      if (outcome instanceof ProviderError) throw outcome;
      if ("error" in outcome) throw outcome.error;
      return {
        text: outcome.text,
        json: outcome.json ?? (request.jsonSchema ? JSON.parse(outcome.text) : null),
        provider: "fake",
        modelUsed:
          "modelUsed" in outcome && typeof outcome.modelUsed === "string"
            ? outcome.modelUsed
            : request.model,
        usage: null,
        latencyMs: 1,
      };
    },
  };
  return { adapter, calls, remaining: () => queue.length };
}
