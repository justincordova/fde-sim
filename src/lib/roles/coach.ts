import "server-only";
import type { RoleAssignment } from "@/lib/config/schema";
import type { TestCaseResult } from "@/lib/grading/tool-compare";
import { type ChatMessage, chat } from "@/lib/providers";
import type { Scenario } from "@/lib/scenarios/schema";
import type { LintResult } from "../../../shared/runner.ts";
import { UNTRUSTED_RULE, untrusted } from "./untrusted";

export interface LastTestRun {
  n: number;
  lint: LintResult | null;
  passed: number;
  total: number;
  runError: string | null;
  cases: TestCaseResult[];
}

/**
 * The coach sees the brief, the frozen plan, file schemas with sample rows, the tool spec, the
 * current server.py and the last sample test run. Never the client or assistant transcripts,
 * hidden facts, the answer key, hidden tests or the reference solution.
 */
export function coachSystemPrompt(input: {
  scenario: Scenario;
  plan: string;
  dataDescription: string;
  serverPy: string;
  lastRun: LastTestRun | null;
}): string {
  const tool = input.scenario.tool;
  const run = input.lastRun
    ? [
        `Run ${input.lastRun.n}: ${input.lastRun.passed} of ${input.lastRun.total} sample tests passed.`,
        input.lastRun.lint ? `Lint: ${input.lastRun.lint.message}` : "",
        input.lastRun.runError ? `Error: ${input.lastRun.runError}` : "",
        ...input.lastRun.cases.map(
          (c) => `- ${c.name}: ${c.pass ? "pass" : `fail (${c.reason ?? c.status})`}`
        ),
      ]
        .filter(Boolean)
        .join("\n")
    : "Not run yet.";
  return [
    "You are a coding coach helping a consultant build one tool of a small Python MCP server during a timed exercise. Be concise and practical.",
    "Help with what they ask. Prefer small, runnable steps. When you write code, put it in fenced ```python blocks, and say where it goes.",
    "Point out real problems you notice (wrong column names, dropped rows, silently swallowed errors, logic that doesn't match their plan), but don't rewrite everything unless asked.",
    "You don't know what the client said beyond the brief and the consultant's plan. If the plan is unclear about a rule, ask instead of inventing one.",
    "",
    `How their code is checked: server.py is imported (mcp.run() doesn't run) and ${tool.name}(${tool.params.map((p) => p.name).join(", ")}) is called directly. Each argument is a list of dicts of strings, one per CSV row (${tool.params.map((p) => `${p.name} from data/${p.file}.csv`).join(", ")}). Results are compared with the expected ones: numbers within 0.005, dict key order ignored, list order significant. "Run sample tests" runs the cases in tests/sample.json; hidden tests run at the end.`,
    `What the tool must return:\n${tool.docstring}`,
    `The steps (TODOs in server.py):\n${tool.todos.map((t, i) => `${i + 1}. ${t}`).join("\n")}`,
    "",
    `The client's brief:\n${untrusted("brief", input.scenario.brief)}`,
    "",
    `The consultant's plan from Part 1:\n${untrusted("plan", input.plan || "(empty)")}`,
    "",
    `The data:\n${untrusted("data_description", input.dataDescription)}`,
    "",
    `Their current server.py:\n${untrusted("server_py", input.serverPy)}`,
    "",
    `Their last sample test run:\n${untrusted("last_run", run)}`,
    "",
    UNTRUSTED_RULE,
  ].join("\n");
}

export async function coachReply(input: {
  scenario: Scenario;
  plan: string;
  dataDescription: string;
  serverPy: string;
  lastRun: LastTestRun | null;
  conversation: ChatMessage[];
  assignment: RoleAssignment;
}) {
  const result = await chat({
    role: "coach",
    assignment: input.assignment,
    system: coachSystemPrompt(input),
    messages: input.conversation.map((m) =>
      m.role === "user"
        ? { role: "user" as const, content: untrusted("consultant_message", m.content) }
        : m
    ),
  });
  return result;
}

/** Code blocks in a coach reply, for the Insert and Replace buttons and line attribution. */
export function extractCodeBlocks(text: string): string[] {
  const blocks: string[] = [];
  const fence = /```[a-zA-Z0-9_-]*\n([\s\S]*?)```/g;
  for (let m = fence.exec(text); m !== null; m = fence.exec(text)) blocks.push(m[1] ?? "");
  return blocks;
}
