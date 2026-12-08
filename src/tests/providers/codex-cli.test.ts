import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  buildCodexArgs,
  CODEX_DISABLED_FEATURES,
  parseCodexEvents,
  renderCodexStdin,
} from "@/lib/providers/codex-cli";
import { parseFeatureNames } from "@/lib/providers/codex-verify";
import { classifyCliError } from "@/lib/providers/errors";
import type { ChatRequest } from "@/lib/providers/types";

const fixture = (name: string) =>
  readFileSync(path.resolve(__dirname, "../fixtures/codex", name), "utf8");

const request: ChatRequest = {
  role: "assistant",
  system: "You are the data assistant.",
  messages: [{ role: "user", content: "count rows" }],
  model: "gpt-6-luna",
  timeoutMs: 45_000,
  lowEffort: true,
};

describe("buildCodexArgs", () => {
  const args = buildCodexArgs(request, { schema: "/t/schema.json", output: "/t/out.txt" });

  it("disables every tool feature", () => {
    for (const feature of CODEX_DISABLED_FEATURES) {
      expect(args.some((a, i) => a === "--disable" && args[i + 1] === feature)).toBe(true);
    }
    expect(CODEX_DISABLED_FEATURES).toEqual(
      expect.arrayContaining([
        "shell_tool",
        "unified_exec",
        "computer_use",
        "browser_use",
        "apps",
        "plugins",
        "multi_agent",
        "image_generation",
        "hooks",
      ])
    );
  });

  it("runs read-only, ephemeral, without user config, AGENTS.md or web search", () => {
    for (const flag of [
      "--ephemeral",
      "--ignore-user-config",
      "--strict-config",
      "--skip-git-repo-check",
      "--json",
    ]) {
      expect(args).toContain(flag);
    }
    expect(args.slice(args.indexOf("-s"), args.indexOf("-s") + 2)).toEqual(["-s", "read-only"]);
    expect(args).toContain("project_doc_max_bytes=0");
    expect(args).toContain('web_search="disabled"');
    expect(args).toContain("model_reasoning_effort=low");
    expect(args.at(-1)).toBe("-");
  });

  it("sends system text and the conversation on stdin, not as arguments", () => {
    expect(args.join(" ")).not.toContain("count rows");
    const stdin = renderCodexStdin(request);
    expect(stdin).toContain("You are the data assistant.");
    expect(stdin).toContain("count rows");
  });
});

describe("parseCodexEvents", () => {
  it("flags any tool execution so the reply can be discarded", () => {
    expect(parseCodexEvents(fixture("tool-used.jsonl")).toolUsed).toBe("command_execution");
  });

  it("reads usage from a clean run", () => {
    expect(parseCodexEvents(fixture("success.jsonl"))).toEqual({
      error: null,
      toolUsed: null,
      usage: { inputTokens: 812, outputTokens: 31 },
    });
  });

  it("surfaces an expired login as not_logged_in", () => {
    const { error } = parseCodexEvents(fixture("expired-login.jsonl"));
    expect(error).toContain("could not be refreshed");
    expect(classifyCliError(error ?? "")).toBe("not_logged_in");
  });
});

describe("parseFeatureNames", () => {
  it("reads the first column of `codex features list`", () => {
    const names = parseFeatureNames(
      "apps                stable   true\nshell_tool  stable  true\n\n"
    );
    expect([...names]).toEqual(["apps", "shell_tool"]);
  });
});
