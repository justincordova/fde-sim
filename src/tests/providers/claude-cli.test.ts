import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { buildClaudeArgs, parseClaudeOutput } from "@/lib/providers/claude-cli";
import { ProviderError } from "@/lib/providers/errors";
import type { ChatRequest } from "@/lib/providers/types";

const fixture = (name: string) =>
  readFileSync(path.resolve(__dirname, "../fixtures/claude", name), "utf8");

const request: ChatRequest = {
  role: "client",
  system: "sys",
  messages: [{ role: "user", content: "hi" }],
  model: "haiku",
  timeoutMs: 45_000,
};
const schemaRequest: ChatRequest = {
  ...request,
  jsonSchema: {
    name: "pick",
    schema: { type: "object", properties: {}, required: [], additionalProperties: false },
  },
};

describe("buildClaudeArgs", () => {
  it("isolates the CLI and passes the system prompt as a file", () => {
    const args = buildClaudeArgs({ ...schemaRequest, lowEffort: true }, "/tmp/x/system.md");
    expect(args).toEqual([
      "-p",
      "--model",
      "haiku",
      "--system-prompt-file",
      "/tmp/x/system.md",
      "--tools",
      "",
      "--safe-mode",
      "--strict-mcp-config",
      "--no-session-persistence",
      "--output-format",
      "json",
      "--json-schema",
      JSON.stringify(schemaRequest.jsonSchema?.schema),
      "--effort",
      "low",
    ]);
    expect(args).not.toContain("--bare");
    expect(args.join(" ")).not.toContain("hi");
  });
});

describe("parseClaudeOutput", () => {
  it("reads structured output, the answering model and usage", () => {
    const parsed = parseClaudeOutput(fixture("structured-success.json"), "", schemaRequest);
    expect(parsed.json).toEqual({ n: 7, w: "river" });
    expect(parsed.modelUsed).toBe("claude-haiku-5-5");
    expect(parsed.usage).toEqual({ inputTokens: 1110, outputTokens: 74 });
  });

  it("treats is_error as a failure even when subtype says success", () => {
    const error = (() => {
      try {
        parseClaudeOutput(fixture("not-logged-in.json"), "", request);
      } catch (e) {
        return e;
      }
    })();
    expect(error).toBeInstanceOf(ProviderError);
    expect((error as ProviderError).kind).toBe("not_logged_in");
    expect((error as ProviderError).message).toContain("fde-sim-login claude");
  });

  it("classifies an unavailable model", () => {
    expect(() => parseClaudeOutput(fixture("model-unavailable.json"), "", request)).toThrow(
      expect.objectContaining({ kind: "model_unavailable" })
    );
  });

  it("classifies non-JSON output by its text, defaulting to malformed", () => {
    expect(() => parseClaudeOutput("", "OAuth token has expired", request)).toThrow(
      expect.objectContaining({ kind: "not_logged_in" })
    );
    expect(() => parseClaudeOutput("garbage", "", request)).toThrow(
      expect.objectContaining({ kind: "malformed" })
    );
  });

  it("reports malformed when structured output is missing", () => {
    const noStructured = JSON.stringify({ type: "result", is_error: false, result: "not json" });
    expect(() => parseClaudeOutput(noStructured, "", schemaRequest)).toThrow(
      expect.objectContaining({ kind: "malformed" })
    );
  });
});
