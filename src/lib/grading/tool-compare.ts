// Whether a tool's result matches the expected one, and the per-case outcome of a test run.
// Comparison happens here, in the app, so expected results never enter a run container.
// Pure, so every rule is unit-tested.

import type { JsonValue, ToolTest } from "@/lib/scenarios/schema";
import type {
  KillReason,
  LintResult,
  ToolCaseOutcome,
  ToolRunEnvelope,
} from "../../../shared/runner.ts";
import { TOOL_RESULT_MARKER } from "../../../shared/runner.ts";

/** Numbers match when they differ by at most this much (cents, and float noise). */
export const NUMBER_TOLERANCE = 0.005;
const MAX_SHOWN = 80;

export interface Comparison {
  pass: boolean;
  /** Where the first difference is and what it is, or null when they match. */
  diff: string | null;
}

function show(value: unknown): string {
  const text = value === undefined ? "nothing" : JSON.stringify(value);
  return text.length > MAX_SHOWN ? `${text.slice(0, MAX_SHOWN - 1)}…` : text;
}

function kind(value: unknown): string {
  if (value === null) return "null";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "object") return "a dict";
  if (typeof value === "number") return "a number";
  if (typeof value === "string") return "a string";
  if (typeof value === "boolean") return "a bool";
  return typeof value;
}

function at(path: string, key: string | number): string {
  return typeof key === "number" ? `${path}[${key}]` : `${path}[${JSON.stringify(key)}]`;
}

function firstDifference(expected: unknown, actual: unknown, path: string): string | null {
  if (typeof expected === "number" && typeof actual === "number") {
    return Math.abs(expected - actual) <= NUMBER_TOLERANCE + 1e-9
      ? null
      : `${path}: expected ${show(expected)}, got ${show(actual)}`;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual)) return `${path}: expected a list, got ${kind(actual)}`;
    for (let i = 0; i < Math.min(expected.length, actual.length); i++) {
      const inner = firstDifference(expected[i], actual[i], at(path, i));
      if (inner) return inner;
    }
    if (expected.length !== actual.length) {
      const extra =
        actual.length > expected.length
          ? `, first extra ${show(actual[expected.length])}`
          : `, first missing ${show(expected[actual.length])}`;
      return `${path}: expected ${expected.length} items, got ${actual.length}${extra}`;
    }
    return null;
  }
  if (expected !== null && typeof expected === "object") {
    if (actual === null || typeof actual !== "object" || Array.isArray(actual))
      return `${path}: expected a dict, got ${kind(actual)}`;
    const e = expected as Record<string, unknown>;
    const a = actual as Record<string, unknown>;
    const missing = Object.keys(e).filter((k) => !(k in a));
    if (missing.length > 0) return `${path}: missing key ${show(missing[0])}`;
    const extra = Object.keys(a).filter((k) => !(k in e));
    if (extra.length > 0) return `${path}: unexpected key ${show(extra[0])}`;
    for (const key of Object.keys(e)) {
      const inner = firstDifference(e[key], a[key], at(path, key));
      if (inner) return inner;
    }
    return null;
  }
  if (expected === actual) return null;
  return kind(expected) === kind(actual)
    ? `${path}: expected ${show(expected)}, got ${show(actual)}`
    : `${path}: expected ${kind(expected)} ${show(expected)}, got ${kind(actual)} ${show(actual)}`;
}

/**
 * Deep equality for tool results: numbers within NUMBER_TOLERANCE, dict key order ignored,
 * list order significant. Booleans are never numbers.
 */
export function compareToolResult(expected: JsonValue, actual: unknown): Comparison {
  const diff = firstDifference(expected, actual, "result");
  return { pass: diff === null, diff };
}

/** The runner's JSON envelope from a run's stdout, or null when the run never printed one. */
export function parseToolEnvelope(stdout: string): ToolRunEnvelope | null {
  const line = stdout
    .split("\n")
    .reverse()
    .find((l) => l.startsWith(TOOL_RESULT_MARKER));
  if (!line) return null;
  try {
    return JSON.parse(line.slice(TOOL_RESULT_MARKER.length)) as ToolRunEnvelope;
  } catch {
    return null;
  }
}

/** The lint line from a `lint` run's stdout. */
export function parseLint(stdout: string): LintResult | null {
  const envelope = parseToolEnvelope(stdout) as { lint?: LintResult | null } | null;
  return envelope?.lint ?? null;
}

export interface TestCaseResult {
  name: string;
  pass: boolean;
  status: ToolCaseOutcome["status"] | "not-run";
  /** One line: why it failed (the first difference, the exception or the timeout). Null on a pass. */
  reason: string | null;
}

export interface ScoredRun {
  passed: number;
  total: number;
  cases: TestCaseResult[];
  /** Why no case could run (import error, crash, timeout), when that's what happened. */
  runError: string | null;
}

export interface RunFacts {
  exitCode: number | null;
  killReason: KillReason | null;
  stderr: string;
}

function runFailure(run: RunFacts): string {
  if (run.killReason === "timeout") return "The test run timed out";
  if (run.killReason === "deadline") return "The test run was stopped at the deadline";
  if (run.killReason === "disk") return "The test run wrote too much";
  const tail = run.stderr.trim().split("\n").at(-1)?.slice(0, 200);
  return `The test run crashed (exit ${run.exitCode ?? "none"})${tail ? `: ${tail}` : ""}`;
}

/** Scores a tests run against the expected results of the cases it was meant to run. */
export function scoreToolRun(
  envelope: ToolRunEnvelope | null,
  tests: ToolTest[],
  run: RunFacts
): ScoredRun {
  const runError = envelope ? envelope.importError : runFailure(run);
  const outcomes = new Map((envelope?.cases ?? []).map((c) => [c.name, c]));
  const cases = tests.map((test): TestCaseResult => {
    const outcome = outcomes.get(test.name);
    if (!outcome)
      return { name: test.name, pass: false, status: "not-run", reason: runError ?? "Not run" };
    if (outcome.status !== "ok")
      return {
        name: test.name,
        pass: false,
        status: outcome.status,
        reason: outcome.error ?? outcome.status,
      };
    const { pass, diff } = compareToolResult(test.expected, outcome.result);
    return { name: test.name, pass, status: "ok", reason: diff };
  });
  return {
    passed: cases.filter((c) => c.pass).length,
    total: cases.length,
    cases,
    runError,
  };
}
