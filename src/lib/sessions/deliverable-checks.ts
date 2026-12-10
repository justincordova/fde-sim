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

/** What follows a heading's separator on its line (":", a long dash, or " - "), or "". */
function afterSeparator(line: string): string {
  const match = /[:–—]|\s-(?=\s|$)/.exec(line);
  return match ? line.slice(match.index + match[0].length).trim() : "";
}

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

/**
 * `headings` counts sections with something written under them: the editor always stores all six
 * heading names, so a heading alone says nothing.
 */
export function checkPlan(text: string): PlanCheck {
  const sections = splitPlan(text);
  const found: string[] = [];
  const missing: string[] = [];
  PLAN_HEADINGS.forEach((heading, i) => {
    ((sections[i] ?? "").trim() !== "" ? found : missing).push(heading);
  });
  // Only what's written under the headings counts, not the heading names themselves.
  const words = sections.reduce((sum, section) => sum + countWords(section), 0);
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
    `Plan sections filled in: ${p.headings.found.length} of ${p.headings.total}${
      p.headings.missing.length > 0 ? ` (empty: ${p.headings.missing.join("; ")})` : ""
    }.`,
    `Plan length: ${p.words} words (target ${PLAN_WORDS.min}–${PLAN_WORDS.max}, ${
      p.wordsInRange ? "within" : "outside"
    } the target).`,
    `Note length: ${n.words} words (limit ${n.max}, ${n.withinLimit ? "within" : "over"} the limit).`,
  ].join("\n");
}

/** What goes under each plan heading; shown as the box's hint. */
export const PLAN_HINTS: Record<(typeof PLAN_HEADINGS)[number], string> = {
  "The problem": "What the client actually needs, in a sentence or two.",
  "What I learned and assume": "The rules the client told you, and what you're assuming.",
  "The parts": "The steps the tool goes through, in order.",
  "The things and how they link": "The records involved and how they connect.",
  "The first version in a week": "What you'd ship first, and who uses it.",
  "Risks and trade-offs": "What could go wrong, and what you chose not to do.",
};

const emptySections = () => PLAN_HEADINGS.map(() => "");

/**
 * Splits a plan into its six sections. The plan is stored as one text with each heading on its
 * own line ("The problem:\n…\n\nWhat I learned and assume:\n…"), written by `joinPlan`, and that
 * exact shape is read back byte for byte so typing never moves the cursor. Any other text (an older
 * free-form plan) is matched loosely by heading; text before the first heading goes to the first.
 */
export function splitPlan(text: string): string[] {
  if (text === "") return emptySections();
  const exact = splitExact(text);
  if (exact) return exact;
  const sections = emptySections();
  let current = 0;
  const lines: string[][] = PLAN_HEADINGS.map(() => []);
  for (const line of text.split("\n")) {
    const n = normalize(line);
    const at = NORMALIZED_HEADINGS.findIndex((h) => isHeadingLine(n, h));
    if (at >= 0) {
      current = at;
      // Text on the heading's own line after its separator (never a hyphen inside "trade-offs").
      const rest = afterSeparator(line);
      if (rest !== "") lines[current]?.push(rest);
      continue;
    }
    lines[current]?.push(line);
  }
  return sections.map((_, i) => (lines[i] ?? []).join("\n").trim());
}

function splitExact(text: string): string[] | null {
  const starts: number[] = [];
  let from = 0;
  for (const [i, heading] of PLAN_HEADINGS.entries()) {
    const marker = i === 0 ? `${heading}:\n` : `\n\n${heading}:\n`;
    const at = i === 0 ? (text.startsWith(marker) ? 0 : -1) : text.indexOf(marker, from);
    if (at < 0) return null;
    starts.push(at);
    from = at + marker.length;
  }
  return PLAN_HEADINGS.map((heading, i) => {
    const bodyStart = (starts[i] ?? 0) + (i === 0 ? 0 : 2) + heading.length + 2;
    const next = starts[i + 1];
    return text.slice(bodyStart, next === undefined ? text.length : next);
  });
}

/** Joins six sections into the stored plan text. An empty plan stays empty. */
export function joinPlan(sections: readonly string[]): string {
  if (sections.every((s) => s === "")) return "";
  return PLAN_HEADINGS.map((heading, i) => `${heading}:\n${sections[i] ?? ""}`).join("\n\n");
}

/**
 * Puts a box's new text into the sections. Heading lines inside it (a whole plan pasted into one
 * box, or the next heading typed out) move what follows them to that heading's box, so the stored
 * text always splits back into the same six boxes.
 */
export function placeSection(sections: readonly string[], index: number, value: string): string[] {
  const next = [...sections];
  const parts: string[][] = PLAN_HEADINGS.map(() => []);
  let current = index;
  let moved = false;
  const lines = value.split("\n");
  for (const [i, line] of lines.entries()) {
    // Inside a box a heading counts only as a line of its own ("The parts:", as in a pasted
    // plan) that isn't the line being typed. Text on a heading's line is never moved, so a
    // sentence that starts with a heading's words ("The problem: nobody…") is left alone.
    const n = normalize(line);
    const at =
      i === lines.length - 1
        ? -1
        : NORMALIZED_HEADINGS.findIndex(
            (h) => isHeadingLine(n, h) && /^\s*(?:[:–—]|-)\s*$/.test(n.slice(h.length))
          );
    if (at >= 0) {
      current = at;
      moved = true;
      continue;
    }
    parts[current]?.push(line);
  }
  if (!moved) {
    next[index] = value;
    return next;
  }
  next[index] = (parts[index] ?? []).join("\n").trim();
  parts.forEach((lines, i) => {
    const text = lines.join("\n").trim();
    if (i === index || text === "") return;
    next[i] = [next[i]?.trim(), text].filter(Boolean).join("\n\n");
  });
  return next;
}
