import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod/v4";
import { chat, chatJson, setAdapterOverride } from "@/lib/providers";
import { ProviderError } from "@/lib/providers/errors";
import { createFakeAdapter } from "@/lib/providers/fake";

const assignment = { provider: "claude-cli" as const, model: "haiku" };
const input = {
  role: "client" as const,
  system: "s",
  messages: [{ role: "user" as const, content: "hi" }],
  assignment,
};

afterEach(() => setAdapterOverride(null));

describe("chat", () => {
  it("retries a transient error once", async () => {
    const fake = createFakeAdapter([
      { error: new ProviderError("claude-cli", "transient", "overloaded") },
      { text: "hello" },
    ]);
    setAdapterOverride(() => fake.adapter);
    await expect(chat(input)).resolves.toMatchObject({ text: "hello" });
    expect(fake.calls).toHaveLength(2);
    expect(fake.calls[0]?.timeoutMs).toBe(45_000);
  });

  it("doesn't retry errors that need the user, like an expired login", async () => {
    const fake = createFakeAdapter([
      { error: new ProviderError("claude-cli", "not_logged_in", "expired") },
      { text: "never" },
    ]);
    setAdapterOverride(() => fake.adapter);
    await expect(chat(input)).rejects.toMatchObject({ kind: "not_logged_in" });
    expect(fake.calls).toHaveLength(1);
  });
});

describe("chatJson", () => {
  const schema = z.object({ qualifiedFactIds: z.array(z.string()) });

  it("sends a strict schema and validates the reply", async () => {
    const fake = createFakeAdapter([{ text: '{"qualifiedFactIds":["a"]}' }]);
    setAdapterOverride(() => fake.adapter);
    const { data } = await chatJson(input, "gate", schema);
    expect(data).toEqual({ qualifiedFactIds: ["a"] });
    expect(fake.calls[0]?.jsonSchema?.schema).toMatchObject({ additionalProperties: false });
  });

  it("retries malformed output once, then fails clearly", async () => {
    const fake = createFakeAdapter([{ text: '{"wrong":1}' }, { text: '{"wrong":2}' }]);
    setAdapterOverride(() => fake.adapter);
    await expect(chatJson(input, "gate", schema)).rejects.toMatchObject({ kind: "malformed" });
    expect(fake.calls).toHaveLength(2);
  });

  it("recovers when the retry is well-formed", async () => {
    const fake = createFakeAdapter([{ text: '{"wrong":1}' }, { text: '{"qualifiedFactIds":[]}' }]);
    setAdapterOverride(() => fake.adapter);
    await expect(chatJson(input, "gate", schema)).resolves.toMatchObject({
      data: { qualifiedFactIds: [] },
    });
  });
});
