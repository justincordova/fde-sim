import "server-only";
import type { RoleAssignment } from "@/lib/config/schema";
import { type ChatMessage, chat } from "@/lib/providers";
import type { Scenario } from "@/lib/scenarios/schema";
import { UNTRUSTED_RULE, untrusted } from "./untrusted";

export interface LastRun {
  n: number;
  exitCode: number | null;
  killReason: string | null;
  stdout: string;
  stderr: string;
  outputFiles: string[];
}

/**
 * The coach sees the brief, the frozen plan, file schemas with sample rows, the current
 * main.py and the last run. Never the client or assistant transcripts, hidden facts, the
 * answer key or the reference solution.
 */
export function coachSystemPrompt(input: {
  scenario: Scenario;
  plan: string;
  dataDescription: string;
  mainPy: string;
  lastRun: LastRun | null;
}): string {
  const contract = input.scenario.outputContract;
  const run = input.lastRun
    ? [
        `Run ${input.lastRun.n}: exit code ${input.lastRun.exitCode ?? "none"}${input.lastRun.killReason ? `, stopped (${input.lastRun.killReason})` : ""}`,
        `Files written: ${input.lastRun.outputFiles.join(", ") || "none"}`,
        `stdout (end):\n${input.lastRun.stdout.slice(-3000)}`,
        `stderr (end):\n${input.lastRun.stderr.slice(-3000)}`,
      ].join("\n")
    : "Not run yet.";
  return [
    "You are a coding coach helping a consultant build a small Python data tool during a timed exercise. Be concise and practical.",
    "Help with what they ask. Prefer small, runnable steps. When you write code, put it in fenced ```python blocks, and say whether it's the whole file or a piece to insert.",
    "Point out real problems you notice (wrong file paths, dropped rows, silently swallowed errors, logic that doesn't match their plan), but don't rewrite everything unless asked.",
    "You don't know what the client said beyond the brief and the consultant's plan. If the plan is unclear about a rule, ask instead of inventing one.",
    "",
    "How their code runs: `python src/main.py` from the working folder. Inputs are data/<name>.csv. The result must be written to output/result.csv. pandas and numpy are available; there's no network.",
    `Required output: ${contract.description} Key column(s): ${contract.keyColumns.map((k) => k.name).join(", ")}.${contract.groupColumn ? ` Group column: ${contract.groupColumn.name}.` : ""}${contract.valueColumns.length ? ` Value columns: ${contract.valueColumns.map((v) => v.name).join(", ")}.` : ""}`,
    "",
    `The client's brief:\n${untrusted("brief", input.scenario.brief)}`,
    "",
    `The consultant's plan from Part 1:\n${untrusted("plan", input.plan || "(empty)")}`,
    "",
    `The data:\n${untrusted("data_description", input.dataDescription)}`,
    "",
    `Their current main.py:\n${untrusted("main_py", input.mainPy)}`,
    "",
    `Their last run:\n${untrusted("last_run", run)}`,
    "",
    UNTRUSTED_RULE,
  ].join("\n");
}

export async function coachReply(input: {
  scenario: Scenario;
  plan: string;
  dataDescription: string;
  mainPy: string;
  lastRun: LastRun | null;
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
