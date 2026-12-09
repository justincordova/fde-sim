import { parseCsv } from "@/lib/csv";
import type { OutputContract } from "@/lib/scenarios/schema";

export interface Scores {
  precision: number;
  recall: number;
  f1: number;
}

export interface ValueMismatch {
  key: string;
  column: string;
  expected: string;
  actual: string;
}

export interface OutputComparison {
  mode: OutputContract["mode"];
  /** Set when the output can't be compared at all (for example a missing column). */
  error: string | null;
  /** Matched = keys (or exact groups) match and every value column is within tolerance. */
  scores: Scores;
  /** Ignores value columns, so a value bug can be told apart from a matching bug. */
  keyOnly: Scores;
  expectedCount: number;
  actualCount: number;
  matchedCount: number;
  /** Group mode: keys that sit in an exactly matched group. */
  correctlyGroupedKeys: number | null;
  missing: string[];
  extra: string[];
  valueMismatches: ValueMismatch[];
  notes: string[];
}

const MAX_EXAMPLES = 10;
const KEY_SEP = " | ";

function score(matched: number, expected: number, actual: number): Scores {
  if (expected === 0 && actual === 0) return { precision: 1, recall: 1, f1: 1 };
  const precision = actual === 0 ? 0 : matched / actual;
  const recall = expected === 0 ? 0 : matched / expected;
  const f1 = precision + recall === 0 ? 0 : (2 * precision * recall) / (precision + recall);
  return { precision, recall, f1 };
}

const normHeader = (h: string) => h.trim().toLowerCase();

function parseNumber(value: string): number | null {
  const cleaned = value.trim().replace(/[$,\s]/g, "");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

function normKey(value: string, type: "string" | "number"): string {
  if (type === "number") {
    const n = parseNumber(value);
    if (n !== null) return String(n);
  }
  return value.trim().toLowerCase();
}

interface Table {
  rows: Map<string, Record<string, string>>;
  groups: Map<string, Set<string>>;
  duplicateKeys: number;
}

function readTable(csv: string, contract: OutputContract, label: string): Table | string {
  const parsed = parseCsv(csv);
  const index = new Map(parsed.header.map((h, i) => [normHeader(h), i]));
  const needed = [
    ...contract.keyColumns.map((c) => c.name),
    ...(contract.groupColumn ? [contract.groupColumn.name] : []),
    ...contract.valueColumns.map((c) => c.name),
  ];
  const missing = needed.filter((n) => !index.has(normHeader(n)));
  if (missing.length > 0)
    return `${label} is missing column${missing.length > 1 ? "s" : ""}: ${missing.join(", ")}`;

  const col = (row: string[], name: string) => row[index.get(normHeader(name)) as number] ?? "";
  const rows = new Map<string, Record<string, string>>();
  const groups = new Map<string, Set<string>>();
  let duplicateKeys = 0;
  for (const row of parsed.rows) {
    const key = contract.keyColumns.map((k) => normKey(col(row, k.name), k.type)).join(KEY_SEP);
    if (rows.has(key)) {
      duplicateKeys++;
      continue;
    }
    rows.set(key, Object.fromEntries(contract.valueColumns.map((v) => [v.name, col(row, v.name)])));
    if (contract.groupColumn) {
      const label = col(row, contract.groupColumn.name).trim();
      if (label === "") continue;
      const members = groups.get(label) ?? new Set<string>();
      members.add(key);
      groups.set(label, members);
    }
  }
  return { rows, groups, duplicateKeys };
}

function valuesMatch(
  key: string,
  expected: Record<string, string>,
  actual: Record<string, string>,
  contract: OutputContract,
  mismatches: ValueMismatch[]
): boolean {
  let ok = true;
  for (const column of contract.valueColumns) {
    const e = expected[column.name] ?? "";
    const a = actual[column.name] ?? "";
    let same: boolean;
    if (column.type === "number") {
      const en = parseNumber(e);
      const an = parseNumber(a);
      same =
        en !== null && an !== null
          ? Math.abs(en - an) <= column.tolerance + 1e-9
          : e.trim() === a.trim();
    } else {
      same = e.trim().toLowerCase() === a.trim().toLowerCase();
    }
    if (!same) {
      ok = false;
      if (mismatches.length < MAX_EXAMPLES)
        mismatches.push({ key, column: column.name, expected: e, actual: a });
    }
  }
  return ok;
}

/** A zero-score comparison with a reason, for output that can't be compared at all. */
export function failed(contract: OutputContract, error: string): OutputComparison {
  const zero = { precision: 0, recall: 0, f1: 0 };
  return {
    mode: contract.mode,
    error,
    scores: zero,
    keyOnly: zero,
    expectedCount: 0,
    actualCount: 0,
    matchedCount: 0,
    correctlyGroupedKeys: contract.mode === "group" ? 0 : null,
    missing: [],
    extra: [],
    valueMismatches: [],
    notes: [],
  };
}

export function compareOutput(
  expectedCsv: string,
  actualCsv: string,
  contract: OutputContract
): OutputComparison {
  const expected = readTable(expectedCsv, contract, "The expected output");
  if (typeof expected === "string") throw new Error(expected);
  const actual = readTable(actualCsv, contract, "result.csv");
  if (typeof actual === "string") return failed(contract, actual);

  const notes: string[] = [];
  if (actual.duplicateKeys > 0) {
    notes.push(
      `${actual.duplicateKeys} repeated key row${actual.duplicateKeys > 1 ? "s were" : " was"} ignored.`
    );
  }
  const mismatches: ValueMismatch[] = [];

  if (contract.mode === "row-set") {
    const e = [...expected.rows.keys()];
    const a = new Set(actual.rows.keys());
    let keyMatched = 0;
    let matched = 0;
    for (const key of e) {
      if (!a.has(key)) continue;
      keyMatched++;
      if (
        valuesMatch(
          key,
          expected.rows.get(key) ?? {},
          actual.rows.get(key) ?? {},
          contract,
          mismatches
        )
      )
        matched++;
    }
    return {
      mode: "row-set",
      error: null,
      scores: score(matched, e.length, a.size),
      keyOnly: score(keyMatched, e.length, a.size),
      expectedCount: e.length,
      actualCount: a.size,
      matchedCount: matched,
      correctlyGroupedKeys: null,
      missing: e.filter((k) => !a.has(k)).slice(0, MAX_EXAMPLES),
      extra: [...a].filter((k) => !expected.rows.has(k)).slice(0, MAX_EXAMPLES),
      valueMismatches: mismatches,
      notes,
    };
  }

  // Group mode: groups are compared as sets of key-sets; size-1 groups are ignored on both sides.
  const signature = (members: Set<string>) => [...members].sort().join(" + ");
  const toSignatures = (t: Table) =>
    new Map([...t.groups.values()].filter((m) => m.size >= 2).map((m) => [signature(m), m]));
  const e = toSignatures(expected);
  const a = toSignatures(actual);
  let keyMatched = 0;
  let matched = 0;
  let groupedKeys = 0;
  for (const [sig, members] of e) {
    if (!a.has(sig)) continue;
    keyMatched++;
    groupedKeys += members.size;
    const allValues = [...members].every((key) =>
      valuesMatch(
        key,
        expected.rows.get(key) ?? {},
        actual.rows.get(key) ?? {},
        contract,
        mismatches
      )
    );
    if (allValues) matched++;
  }
  return {
    mode: "group",
    error: null,
    scores: score(matched, e.size, a.size),
    keyOnly: score(keyMatched, e.size, a.size),
    expectedCount: e.size,
    actualCount: a.size,
    matchedCount: matched,
    correctlyGroupedKeys: groupedKeys,
    missing: [...e.keys()].filter((s) => !a.has(s)).slice(0, MAX_EXAMPLES),
    extra: [...a.keys()].filter((s) => !e.has(s)).slice(0, MAX_EXAMPLES),
    valueMismatches: mismatches,
    notes,
  };
}
