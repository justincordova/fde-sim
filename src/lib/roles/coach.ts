import "server-only";
import { z } from "zod/v4";
import type { RoleAssignment } from "@/lib/config/schema";
import { parseCsv } from "@/lib/csv";
import type { TestCaseResult } from "@/lib/grading/tool-compare";
import { type ChatMessage, chat, chatJson } from "@/lib/providers";
import type { Scenario } from "@/lib/scenarios/schema";
import type { LintResult } from "../../../shared/runner.ts";
import { UNTRUSTED_RULE, untrusted } from "./untrusted";

/** Rows of each data file the coach reads, like a person skimming the CSV. */
export const COACH_SAMPLE_ROWS = 60;
/** Columns with at most this many distinct values get them listed. */
const DISTINCT_LIST_MAX = 12;
export const COACH_GATE_CONTEXT_MESSAGES = 12;
/** The prompt asks for 8 lines at most; the guard allows a little slack before rejecting. */
export const MAX_COACH_CODE_LINES = 12;

export interface LastTestRun {
  /** The candidate's run number, or null for a run the coach made itself. */
  n: number | null;
  /** The coach ran it before this turn because server.py had changed since the last run. */
  auto: boolean;
  /** It ran on the server.py sent with this message. */
  current: boolean;
  lint: LintResult | null;
  passed: number;
  total: number;
  runError: string | null;
  cases: TestCaseResult[];
}

export interface CoachContext {
  scenario: Scenario;
  plan: string;
  /** From describeFilesForCoach: headers, value hints and up to 60 rows per file. */
  data: string;
  /** tests/sample.json as the candidate sees it. */
  sampleTests: string;
  serverPy: string;
  lastRun: LastTestRun | null;
}

// ─── Context ─────────────────────────────────────────────────────────────────

function csvLine(values: string[]): string {
  return values.map((v) => (/[",\n]/.test(v) ? `"${v.replaceAll('"', '""')}"` : v)).join(",");
}

const short = (v: string) => (v.length > 40 ? `${v.slice(0, 39)}…` : v);

/**
 * What the coach "reads" from data/*.csv: row count, columns, blanks and distinct-value hints
 * per column, then the first 60 rows. Values stay strings exactly as written.
 */
export function describeFilesForCoach(files: Array<{ name: string; content: string }>): string {
  return files
    .map(({ name, content }) => {
      let parsed: ReturnType<typeof parseCsv>;
      try {
        parsed = parseCsv(content);
      } catch (error) {
        return `File data/${name}: couldn't be parsed (${(error as Error).message}).`;
      }
      const { header, rows } = parsed;
      const hints = header.map((column, i) => {
        const values = rows.map((r) => r[i] ?? "");
        const blanks = values.filter((v) => v.trim() === "").length;
        const distinct = [...new Set(values)];
        const listed =
          distinct.length <= DISTINCT_LIST_MAX
            ? `values ${distinct.map((v) => JSON.stringify(short(v))).join(", ")}`
            : `${distinct.length} distinct values`;
        return `- ${column}: ${listed}${blanks > 0 ? `; ${blanks} blank` : ""}`;
      });
      const shown = Math.min(rows.length, COACH_SAMPLE_ROWS);
      const sample = [header, ...rows.slice(0, COACH_SAMPLE_ROWS)].map(csvLine).join("\n");
      return [
        `File data/${name}: ${rows.length} rows. Columns: ${header.join(", ")}`,
        ...hints,
        `${shown === rows.length ? "All" : `First ${shown} of ${rows.length}`} rows (row 1 is the first data row after the header):`,
        sample,
      ].join("\n");
    })
    .join("\n\n");
}

export function describeLastRun(run: LastTestRun | null): string {
  if (!run) return "No sample test run yet.";
  const who =
    run.n === null
      ? "You ran the sample tests yourself on their current server.py (they didn't run them)."
      : `Run ${run.n}: ${run.passed} of ${run.total} sample tests passed.`;
  return [
    who,
    run.n === null ? `${run.passed} of ${run.total} sample tests passed.` : "",
    run.current
      ? "This run is on their current server.py."
      : "This run is on an older server.py; they've changed it since, and the tests couldn't be re-run.",
    run.lint ? `Lint: ${run.lint.message}` : "",
    run.runError ? `Error: ${run.runError}` : "",
    ...run.cases.map((c) => `- ${c.name}: ${c.pass ? "pass" : `fail (${c.reason ?? c.status})`}`),
  ]
    .filter(Boolean)
    .join("\n");
}

function steps(scenario: Scenario): string {
  return scenario.tool.todos.map((t, i) => `${i + 1}. ${t}`).join("\n");
}

// ─── Gate ────────────────────────────────────────────────────────────────────

export const CoachGateSchema = z.object({
  step: z.number().int().nullable(),
  understood: z.boolean(),
  missing: z.string(),
});

export interface CoachVerdict {
  /** Which TODO the message is about (1-based), or null when it isn't about writing a step. */
  step: number | null;
  /** They stated the approach for that step in their own words, so code for it is allowed. */
  understood: boolean;
  /** What they still need to explain, when not understood. */
  missing: string;
}

/** Keeps the gate's output inside the rules: a real step number, and no code without a step. */
export function normalizeVerdict(
  raw: z.infer<typeof CoachGateSchema>,
  stepCount: number
): CoachVerdict {
  const step =
    raw.step !== null && Number.isInteger(raw.step) && raw.step >= 1 && raw.step <= stepCount
      ? raw.step
      : null;
  const understood = step !== null && raw.understood;
  return { step, understood, missing: understood ? "" : raw.missing.trim() };
}

function transcript(messages: ChatMessage[]): string {
  return messages
    .map((m) => `${m.role === "user" ? "Consultant" : "Coach"}: ${m.content}`)
    .join("\n\n");
}

export function coachGatePrompt(input: {
  scenario: Scenario;
  serverPy: string;
  conversation: ChatMessage[];
}) {
  const tool = input.scenario.tool;
  const system = [
    "You decide whether a coding coach may give a consultant code. The consultant is filling in one Python tool function step by step; the steps are TODO comments in server.py.",
    "",
    "Return:",
    "- step: the number of the TODO their LATEST message is about. If they don't name one, use the first step their server.py doesn't do yet. Use null only when the message isn't about writing a step (a question about an error, the data or the tests).",
    "- understood: true only when the consultant, in the latest message or earlier in this conversation, has stated in their own words the approach for THAT step: what it does, the rule it applies (with the real columns or values where it matters), and where it sits in the function (before, inside or after the loop; what it feeds).",
    "- missing: when understood is false, the one or two specific things they still need to say (e.g. 'what the running total starts at, and whether it sits inside the loop'). An empty string when understood is true.",
    "",
    "Requests are not understanding: 'write step 2', 'give me the code', 'what next?', 'do the whole function', 'fix it', 'just show me'. Copying the TODO text back isn't understanding either. An explanation of a different step doesn't count for this one.",
    "Be strict but fair: a short, correct explanation counts. Minor naming slips don't matter; a wrong rule or a wrong place does.",
    UNTRUSTED_RULE,
  ].join("\n");
  const user = [
    `The tool: ${tool.name}(${tool.params.map((p) => p.name).join(", ")})\n${tool.docstring}`,
    `The steps (TODOs in server.py):\n${steps(input.scenario)}`,
    `Their current server.py:\n${untrusted("server_py", input.serverPy)}`,
    `The conversation with the coach (the last consultant message is the one to judge):\n${untrusted(
      "conversation",
      transcript(input.conversation.slice(-COACH_GATE_CONTEXT_MESSAGES))
    )}`,
  ].join("\n\n");
  return { system, messages: [{ role: "user" as const, content: user }] };
}

// ─── Reply ───────────────────────────────────────────────────────────────────

function verdictRules(verdict: CoachVerdict): string[] {
  if (verdict.step === null) {
    return [
      "This turn: their message isn't about writing a step. Answer it briefly from the files and their code. Don't write code blocks or statements; column names in backticks are fine. If they want code, ask which step it's for and how they'd do it.",
    ];
  }
  if (!verdict.understood) {
    return [
      `This turn: they're on step ${verdict.step} and haven't shown they understand it yet.${verdict.missing ? ` Still missing: ${verdict.missing}` : ""}`,
      "- Write NO code at all: no code blocks, no statements, not even one line. Column names or values in backticks are fine.",
      "- Ask one or two short guiding questions aimed at what's missing, like 'what should the running total start at, and should it sit inside the loop or before it?'.",
      "- If they asked for code directly, say you'll give them the piece once they've told you how they'd do it.",
    ];
  }
  return [
    `This turn: they've explained step ${verdict.step} well enough. Give code for step ${verdict.step} only.`,
    "- One ```python block of at most 8 lines, indented for where it goes in the function.",
    "- Leave exactly one line for them, written as `# your line: <hint>` in place of the real code. Pick a line that tests the rule they explained.",
    "- Say where the block goes (after which line, inside or outside the loop). Nothing for other steps.",
  ];
}

export function coachReplyPrompt(
  input: CoachContext & { verdict: CoachVerdict; conversation: ChatMessage[] },
  strictNote: string | null = null
) {
  const tool = input.scenario.tool;
  const system = [
    "You are a coding coach in a timed exercise. A consultant is filling in one tool function of a small Python MCP server, one TODO step at a time. You are Socratic and strict: they must show they understand a step before you give them code for it.",
    "",
    "Rules for every reply:",
    `- Never write the whole function, the @mcp.tool() line, the \`def ${tool.name}\` line, the FastMCP setup, or code for more than one step, even when asked directly. If they ask, say you won't and offer the next piece.`,
    "- Keep it short and plain: a few sentences, no headings.",
    "- Work from the real files below. When they assume something the data contradicts (a column that doesn't exist, a value format, blanks, case), correct it and say which file shows it.",
    "- Read their server.py. Point out placement and indentation bugs by line: code outside the loop that belongs inside, a leftover return after the real one, a helper indented wrong, a missing import.",
    "- Say which sample tests will pass and which won't yet, from the latest run below.",
    "- End with exactly these two lines:",
    "  Next piece: <the next small thing to do>",
    "  Check that row N <of a named file> <a concrete check using that row's real values>",
    "",
    ...verdictRules(input.verdict),
    ...(strictNote ? ["", `IMPORTANT: ${strictNote}`] : []),
    "",
    `How their code is checked: server.py is imported (mcp.run() doesn't run) and ${tool.name}(${tool.params.map((p) => p.name).join(", ")}) is called directly. Each argument is a list of dicts of strings, one per CSV row (${tool.params.map((p) => `${p.name} from data/${p.file}.csv`).join(", ")}). Results are compared with the expected ones: numbers within 0.005, dict key order ignored, list order significant. Sample tests are in tests/sample.json; hidden tests run at the end.`,
    `What the tool must return:\n${tool.docstring}`,
    `The steps (TODOs in server.py):\n${steps(input.scenario)}`,
    "",
    `The client's brief:\n${untrusted("brief", input.scenario.brief)}`,
    "",
    `The consultant's plan from Part 1:\n${untrusted("plan", input.plan || "(empty)")}`,
    "",
    `The data files:\n${untrusted("data_files", input.data)}`,
    "",
    `tests/sample.json:\n${untrusted("sample_tests", input.sampleTests)}`,
    "",
    `Their current server.py:\n${untrusted("server_py", input.serverPy)}`,
    "",
    `The latest sample test run:\n${untrusted("last_run", describeLastRun(input.lastRun))}`,
    "",
    UNTRUSTED_RULE,
  ].join("\n");
  const messages = input.conversation.map((m) =>
    m.role === "user"
      ? { role: "user" as const, content: untrusted("consultant_message", m.content) }
      : m
  );
  return { system, messages };
}

// ─── Guard ───────────────────────────────────────────────────────────────────

const FENCE = /(```|~~~)[^\n`~]*\n?([\s\S]*?)(?:\1|$)/g;

/** Fenced code blocks (``` or ~~~), including an unclosed last one. */
export function extractCodeBlocks(text: string): string[] {
  const blocks: string[] = [];
  for (const m of text.matchAll(FENCE)) blocks.push(m[2] ?? "");
  return blocks;
}

// Python shapes, case-sensitive: prose starts sentences with a capital ("For each team:").
const INDENTED = /^(?: {4,}|\t)\S/;
const CODE_LIKE = /[=()[\]{}]|:\s*$|^\s*(?:return|import|for|if|def|while|with)\b/;
const CALL_OR_INDEX = /\w\(|\w\[|\)\.\w/;
const LIST_ITEM = /^\s*(?:[-*+]|\d+[.)])\s/;
const BLOCK_STATEMENT = new RegExp(
  [
    String.raw`^\s*for\s+[\w, ()]+\s+in\s+[^:]+:\s*$`,
    String.raw`^\s*(?:if|elif|while)\s+[^:]+:\s*$`,
    String.raw`^\s*(?:else|try|finally)\s*:\s*$`,
    String.raw`^\s*except\b[^:]*:\s*$`,
    String.raw`^\s*(?:def|class)\s+\w+[^:]*:\s*$`,
    String.raw`^\s*with\s+.+\s+as\s+\w+\s*:\s*$`,
  ].join("|")
);
const SIMPLE_STATEMENT = /^\s*(?:return\s+\S|import\s+\w|from\s+[\w.]+\s+import\b)/;
// The right side must start like code and the line can't be a question ("total = 340, right?").
const ASSIGNMENT = /^\s*[\w.[\]'"]+\s*(?:=|\+=|-=|\*=|\/=)\s*[\w([{'"-][^?]*$/;

/**
 * Lines of Python outside fences: an indented code-looking line that isn't a list continuation,
 * a statement, or an assignment.
 */
function bareCodeFlags(lines: string[]): boolean[] {
  let previous = "";
  return lines.map((line) => {
    if (line.trim() === "") return false;
    const continuesProse =
      LIST_ITEM.test(previous) || (INDENTED.test(previous) && !CODE_LIKE.test(previous));
    // A call or subscript on a name is code even right after a list item.
    const indentedCode =
      INDENTED.test(line) && CODE_LIKE.test(line) && (!continuesProse || CALL_OR_INDEX.test(line));
    const bare = line.replace(/\s+#.*$/, "");
    const code =
      indentedCode ||
      BLOCK_STATEMENT.test(line) ||
      SIMPLE_STATEMENT.test(line) ||
      ASSIGNMENT.test(bare);
    previous = code ? "" : line;
    return code;
  });
}

/** Inline code that is a statement rather than a name or a call, e.g. `total = sum(x)`. */
const INLINE_CODE = /`([^`\n]+)`/g;
function isInlineStatement(span: string): boolean {
  // Keyword arguments inside a call (`groupby("team", as_index=False)`) aren't assignments.
  let outer = span;
  for (let i = 0; i < 5 && /\([^()]*\)/.test(outer); i++)
    outer = outer.replace(/\([^()]*\)/g, "()");
  if (/(?:^|[^=!<>])=(?!=)/.test(outer) || /^\s*(?:for|if|return|import|from)\s/.test(span))
    return true;
  // A comprehension or a lambda is a whole step of logic in one expression, not a name or call.
  return /\bfor\b.+\bin\b/.test(span) || /\blambda\b/.test(span);
}

/** Lines of Python written outside code fences. */
export function bareCodeLines(text: string): string[] {
  const lines = text.replace(FENCE, "").split("\n");
  const flags = bareCodeFlags(lines);
  return lines.filter((_, i) => flags[i]);
}

const codeLines = (block: string) => block.replace(/\n+$/, "").split("\n").length;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Why a coach reply breaks the coach's rules, or an empty list when it doesn't. Pure, so the
 * restriction doesn't depend on the model following its prompt.
 */
export function coachReplyProblems(
  text: string,
  rules: { toolName: string; codeAllowed: boolean }
): string[] {
  const problems: string[] = [];
  if (/@mcp\.tool/.test(text)) problems.push("it contains the @mcp.tool() line");
  if (new RegExp(`\\bdef\\s+${escapeRegExp(rules.toolName)}\\s*\\(`).test(text))
    problems.push(`it contains the def ${rules.toolName} line`);
  if (/\bmcp\s*=\s*FastMCP\b/.test(text)) problems.push("it contains the FastMCP setup");
  const bare = bareCodeLines(text);
  const blocks = extractCodeBlocks(text).filter((b) => b.trim() !== "");
  if (bare.length > 0) blocks.push(bare.join("\n"));
  const inline = [...text.replace(FENCE, "").matchAll(INLINE_CODE)].some((m) =>
    isInlineStatement(m[1] ?? "")
  );
  if (!rules.codeAllowed && (blocks.length > 0 || inline))
    problems.push("it contains code, but they haven't explained the step yet");
  const longest = Math.max(0, ...blocks.map(codeLines));
  if (longest > MAX_COACH_CODE_LINES)
    problems.push(`a code block has ${longest} lines (at most ${MAX_COACH_CODE_LINES})`);
  const total = blocks.reduce((sum, b) => sum + codeLines(b), 0);
  if (blocks.length > 1 && total > MAX_COACH_CODE_LINES)
    problems.push(`it has ${total} lines of code in total (at most ${MAX_COACH_CODE_LINES})`);
  return problems;
}

/** The last resort: the reply with every code block and forbidden line removed. */
export function questionsOnly(text: string, toolName: string, verdict: CoachVerdict): string {
  const def = new RegExp(`\\bdef\\s+${escapeRegExp(toolName)}\\s*\\(`);
  const lines = text
    .replace(FENCE, "")
    .replace(INLINE_CODE, (span, inner: string) => (isInlineStatement(inner) ? "" : span))
    .split("\n");
  const code = bareCodeFlags(lines);
  const stripped = lines
    .filter(
      (line, i) => !/@mcp\.tool|\bmcp\s*=\s*FastMCP\b/.test(line) && !def.test(line) && !code[i]
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (stripped.length >= 40) return stripped;
  const ask = verdict.missing
    ? `Tell me in your own words: ${verdict.missing}`
    : "Tell me in your own words what this step does, the rule it applies, and where it sits in the function.";
  const next = verdict.step === null ? "pick the step you're on" : `explain step ${verdict.step}`;
  return `I won't write that code for you, but I'll help with it piece by piece. ${ask}\n\nNext piece: ${next}.`;
}

// ─── Turn ────────────────────────────────────────────────────────────────────

export interface CoachTurnResult {
  text: string;
  verdict: CoachVerdict;
  /** The guard rejected the first reply; `fellBack` means the second was stripped to questions. */
  guard: { retried: boolean; fellBack: boolean; problems: string[] };
  waitMs: number;
  models: string[];
}

/**
 * One coach turn, like the client: a gate call decides which step the message is about and
 * whether the consultant has explained it, then a reply call gets that verdict. A structural
 * guard checks the reply, asks once more with a stricter note, then strips it to questions.
 */
export async function coachTurn(
  input: CoachContext & { conversation: ChatMessage[]; assignment: RoleAssignment }
): Promise<CoachTurnResult> {
  const { scenario, assignment } = input;
  const models: string[] = [];
  let waitMs = 0;

  const gate = coachGatePrompt(input);
  const gated = await chatJson(
    { role: "coach", lowEffort: true, assignment, ...gate },
    "coach_gate",
    CoachGateSchema
  );
  waitMs += gated.result.latencyMs;
  models.push(gated.result.modelUsed);
  const verdict = normalizeVerdict(gated.data, scenario.tool.todos.length);
  const rules = { toolName: scenario.tool.name, codeAllowed: verdict.understood };

  const reply = async (strictNote: string | null) => {
    const result = await chat({
      role: "coach",
      assignment,
      ...coachReplyPrompt({ ...input, verdict }, strictNote),
    });
    waitMs += result.latencyMs;
    models.push(result.modelUsed);
    return result.text;
  };

  let text = await reply(null);
  const problems = coachReplyProblems(text, rules);
  let retried = false;
  let fellBack = false;
  if (problems.length > 0) {
    retried = true;
    text = await reply(
      `Your previous reply broke the rules (${problems.join("; ")}). Write it again and follow them exactly.${verdict.understood ? ` At most 8 lines of code, for step ${verdict.step} only.` : " No code at all."}`
    );
    if (coachReplyProblems(text, rules).length > 0) {
      fellBack = true;
      text = questionsOnly(text, scenario.tool.name, verdict);
    }
  }
  return {
    text,
    verdict,
    guard: { retried, fellBack, problems },
    waitMs,
    models: [...new Set(models)],
  };
}
