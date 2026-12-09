// Advisory checks on the plan and the note, shown live under the editors and given to the
// grader. Pure, so the browser and the server share them.

export const PLAN_HEADINGS = [
  "The problem",
  "What I learned and assume",
  "The parts",
  "The things and how they link",
  "The first version in a week",
  "Risks and trade-offs",
] as const;

export const PLAN_WORDS = { min: 200, max: 300 } as const;
export const NOTE_MAX_WORDS = 60;

export const PLAN_PLACEHOLDER = PLAN_HEADINGS.map((h) => `${h}:`).join("\n\n");

export function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

/** Lowercase, "&" as "and", hyphens inside words dropped, markup and spacing collapsed. */
function normalize(line: string): string {
  return line
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/&/g, " and ")
    .replace(/(?<=[a-z])-(?=[a-z])/g, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^(?:#+|>)\s*/, "")
    .replace(/^(?:\d+[.)]|[-•])\s+/, "");
}

const NORMALIZED_HEADINGS = PLAN_HEADINGS.map(normalize);

/** A line is a heading when it is the heading alone, or the heading followed by ":" or a dash. */
function isHeadingLine(line: string, heading: string): boolean {
  if (!line.startsWith(heading)) return false;
  const rest = line.slice(heading.length).trimStart();
  return rest === "" || /^[:–—-]/.test(rest);
}

export interface PlanCheck {
  headings: { found: string[]; missing: string[]; total: number };
  words: number;
  wordsInRange: boolean;
}

export function checkPlan(text: string): PlanCheck {
  const lines = text.split("\n").map(normalize);
  const found: string[] = [];
  const missing: string[] = [];
  PLAN_HEADINGS.forEach((heading, i) => {
    const target = NORMALIZED_HEADINGS[i] ?? "";
    (lines.some((line) => isHeadingLine(line, target)) ? found : missing).push(heading);
  });
  const words = countWords(text);
  return {
    headings: { found, missing, total: PLAN_HEADINGS.length },
    words,
    wordsInRange: words >= PLAN_WORDS.min && words <= PLAN_WORDS.max,
  };
}

export interface NoteCheck {
  words: number;
  max: number;
  withinLimit: boolean;
}

export function checkNote(text: string): NoteCheck {
  const words = countWords(text);
  return { words, max: NOTE_MAX_WORDS, withinLimit: words <= NOTE_MAX_WORDS };
}

/** The checks in words, for the grader. */
export function describeDeliverableChecks(plan: string, note: string): string {
  const p = checkPlan(plan);
  const n = checkNote(note);
  return [
    `Plan headings: ${p.headings.found.length} of ${p.headings.total}${
      p.headings.missing.length > 0 ? ` (missing: ${p.headings.missing.join("; ")})` : ""
    }.`,
    `Plan length: ${p.words} words (target ${PLAN_WORDS.min}–${PLAN_WORDS.max}, ${
      p.wordsInRange ? "within" : "outside"
    } the target).`,
    `Note length: ${n.words} words (limit ${n.max}, ${n.withinLimit ? "within" : "over"} the limit).`,
  ].join("\n");
}
