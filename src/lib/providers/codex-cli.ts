import "server-only";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { neutralizeSystemTag } from "@/lib/security/markup";
import { buildCliEnv } from "./cli-env";
import { renderConversation } from "./conversation";
import { classifyCliError, ProviderError } from "./errors";
import { runProcess, withTempDir } from "./process";
import type { Adapter, ChatRequest, ChatResult, TokenUsage } from "./types";

/** Every Codex feature that can run commands, browse, call apps, spawn agents or make images. */
export const CODEX_DISABLED_FEATURES = [
  "shell_tool",
  "unified_exec",
  "computer_use",
  "browser_use",
  "browser_use_external",
  "in_app_browser",
  "apps",
  "plugins",
  "multi_agent",
  "image_generation",
  "hooks",
] as const;

export const CODEX_CONFIG_OVERRIDES = ["project_doc_max_bytes=0", 'web_search="disabled"'] as const;

/** Item types that are only text. Anything else in the event stream means a tool ran. */
const TEXT_ITEM_TYPES = new Set(["agent_message", "reasoning"]);

export function buildCodexBaseArgs(): string[] {
  return [
    "exec",
    "-s",
    "read-only",
    "--skip-git-repo-check",
    "--ephemeral",
    "--ignore-user-config",
    "--strict-config",
    ...CODEX_DISABLED_FEATURES.flatMap((f) => ["--disable", f]),
    ...CODEX_CONFIG_OVERRIDES.flatMap((c) => ["-c", c]),
  ];
}

export function buildCodexArgs(
  request: ChatRequest,
  files: { schema: string | null; output: string }
): string[] {
  return [
    ...buildCodexBaseArgs(),
    "-m",
    request.model,
    "--json",
    ...(files.schema ? ["--output-schema", files.schema] : []),
    "-o",
    files.output,
    ...(request.lowEffort ? ["-c", "model_reasoning_effort=low"] : []),
    "-",
  ];
}

export function renderCodexStdin(request: ChatRequest): string {
  return `<system_instructions>\n${neutralizeSystemTag(request.system)}\n</system_instructions>\n\n${renderConversation(request.messages)}`;
}

interface CodexEvent {
  type?: string;
  message?: string;
  error?: { message?: string };
  item?: { type?: string };
  usage?: { input_tokens?: number; cached_input_tokens?: number; output_tokens?: number };
}

/** Reads the `--json` event stream: errors, tool use, and token usage. */
export function parseCodexEvents(stdout: string): {
  error: string | null;
  toolUsed: string | null;
  usage: TokenUsage | null;
} {
  let error: string | null = null;
  let toolUsed: string | null = null;
  let usage: TokenUsage | null = null;
  for (const line of stdout.split("\n")) {
    if (!line.trim().startsWith("{")) continue;
    let event: CodexEvent;
    try {
      event = JSON.parse(line) as CodexEvent;
    } catch {
      continue;
    }
    if (event.type === "error" && event.message) error = event.message;
    if (event.type === "turn.failed") error = event.error?.message ?? error ?? "turn failed";
    if (
      (event.type === "item.started" || event.type === "item.completed") &&
      event.item?.type &&
      !TEXT_ITEM_TYPES.has(event.item.type)
    ) {
      toolUsed = event.item.type;
    }
    if (event.type === "turn.completed" && event.usage) {
      usage = {
        inputTokens: event.usage.input_tokens ?? 0,
        outputTokens: event.usage.output_tokens ?? 0,
      };
    }
  }
  return { error, toolUsed, usage };
}

export function createCodexCliAdapter(
  command = "codex",
  /** Resolves to an error message when the setup check has blocked codex-cli. */
  isBlocked: () => Promise<string | null> = async () => null
): Adapter {
  return {
    id: "codex-cli",
    async chat(request) {
      const blocked = await isBlocked();
      if (blocked) throw new ProviderError("codex-cli", "blocked", blocked);
      const started = Date.now();
      return withTempDir(async (dir): Promise<ChatResult> => {
        const output = path.join(dir, "last-message.txt");
        let schema: string | null = null;
        if (request.jsonSchema) {
          schema = path.join(dir, "schema.json");
          await writeFile(schema, JSON.stringify(request.jsonSchema.schema), { mode: 0o600 });
        }
        // The model's work folder is an empty subfolder, so even a read-only tool would see nothing.
        const work = path.join(dir, "work");
        await mkdir(work);
        const result = await runProcess(command, buildCodexArgs(request, { schema, output }), {
          cwd: work,
          env: buildCliEnv("codex"),
          stdin: renderCodexStdin(request),
          timeoutMs: request.timeoutMs,
        });
        if (result.notFound)
          throw new ProviderError("codex-cli", "not_installed", "codex not found");
        if (result.timedOut) {
          throw new ProviderError(
            "codex-cli",
            "timeout",
            `No reply within ${request.timeoutMs / 1000} s.`
          );
        }
        const events = parseCodexEvents(result.stdout);
        if (events.toolUsed) {
          // Never shown and never saved.
          throw new ProviderError("codex-cli", "tool_used", events.toolUsed);
        }
        if (events.error || result.exitCode !== 0) {
          const text = events.error ?? result.stderr.slice(-1000);
          throw new ProviderError("codex-cli", classifyCliError(text), text.slice(0, 500));
        }
        const text = (await readFile(output, "utf8").catch(() => "")).trim();
        if (!text) throw new ProviderError("codex-cli", "malformed", "empty reply");
        let json: unknown = null;
        if (request.jsonSchema) {
          try {
            json = JSON.parse(text);
          } catch {
            throw new ProviderError("codex-cli", "malformed", "reply wasn't valid JSON");
          }
        }
        return {
          text,
          json,
          provider: "codex-cli",
          modelUsed: request.model,
          usage: events.usage,
          latencyMs: Date.now() - started,
        };
      });
    },
  };
}
