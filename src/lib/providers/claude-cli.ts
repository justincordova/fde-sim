import "server-only";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { buildCliEnv } from "./cli-env";
import { renderConversation } from "./conversation";
import { classifyCliError, ProviderError } from "./errors";
import { runProcess, withTempDir } from "./process";
import type { Adapter, ChatRequest, ChatResult, TokenUsage } from "./types";

export function buildClaudeArgs(request: ChatRequest, systemPromptFile: string): string[] {
  return [
    "-p",
    "--model",
    request.model,
    "--system-prompt-file",
    systemPromptFile,
    "--tools",
    "",
    "--safe-mode",
    "--strict-mcp-config",
    "--no-session-persistence",
    "--output-format",
    "json",
    ...(request.jsonSchema ? ["--json-schema", JSON.stringify(request.jsonSchema.schema)] : []),
    ...(request.lowEffort ? ["--effort", "low"] : []),
  ];
}

interface ClaudeJsonResult {
  type?: string;
  subtype?: string;
  is_error?: boolean;
  result?: string;
  structured_output?: unknown;
  api_error_status?: number | null;
  modelUsage?: Record<string, unknown>;
  usage?: {
    input_tokens?: number;
    output_tokens?: number;
    cache_creation_input_tokens?: number;
    cache_read_input_tokens?: number;
  };
}

/** Parses `claude -p --output-format json`. `is_error` is authoritative: `subtype` can say success on failure. */
export function parseClaudeOutput(
  stdout: string,
  stderr: string,
  request: ChatRequest
): Omit<ChatResult, "latencyMs" | "provider"> {
  let parsed: ClaudeJsonResult;
  try {
    parsed = JSON.parse(stdout.trim()) as ClaudeJsonResult;
  } catch {
    const text = `${stderr}\n${stdout}`.trim();
    const kind = classifyCliError(text);
    throw new ProviderError(
      "claude-cli",
      kind === "unknown" ? "malformed" : kind,
      text.slice(0, 500)
    );
  }

  if (parsed.is_error) {
    const text = `${parsed.result ?? ""} ${stderr}`.trim();
    throw new ProviderError(
      "claude-cli",
      classifyCliError(text, parsed.api_error_status),
      text.slice(0, 500)
    );
  }

  const text = parsed.result ?? "";
  let json: unknown = null;
  if (request.jsonSchema) {
    json = parsed.structured_output ?? null;
    if (json === null) {
      try {
        json = JSON.parse(text);
      } catch {
        throw new ProviderError("claude-cli", "malformed", "no structured output in the reply");
      }
    }
  }

  const u = parsed.usage;
  const usage: TokenUsage | null = u
    ? {
        inputTokens:
          (u.input_tokens ?? 0) +
          (u.cache_creation_input_tokens ?? 0) +
          (u.cache_read_input_tokens ?? 0),
        outputTokens: u.output_tokens ?? 0,
      }
    : null;

  return {
    text,
    json,
    modelUsed: Object.keys(parsed.modelUsage ?? {})[0] ?? request.model,
    usage,
  };
}

export function createClaudeCliAdapter(command = "claude"): Adapter {
  return {
    id: "claude-cli",
    async chat(request) {
      const started = Date.now();
      return withTempDir(async (dir) => {
        const systemFile = path.join(dir, "system.md");
        await writeFile(systemFile, request.system, { mode: 0o600 });
        const result = await runProcess(command, buildClaudeArgs(request, systemFile), {
          cwd: dir,
          env: buildCliEnv("claude"),
          stdin: renderConversation(request.messages),
          timeoutMs: request.timeoutMs,
        });
        if (result.notFound)
          throw new ProviderError("claude-cli", "not_installed", "claude not found");
        if (result.timedOut) {
          throw new ProviderError(
            "claude-cli",
            "timeout",
            `No reply within ${request.timeoutMs / 1000} s.`
          );
        }
        const parsed = parseClaudeOutput(result.stdout, result.stderr, request);
        return { ...parsed, provider: "claude-cli", latencyMs: Date.now() - started };
      });
    },
  };
}
