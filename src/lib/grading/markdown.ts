import { RUBRIC_DIMENSIONS } from "@/lib/scenarios/schema";
import { DIMENSION_LABELS } from "./score";
import type { Grade } from "./types";

const pct = (n: number) => `${Math.round(n * 100)}%`;
const minutes = (ms: number | null) => (ms === null ? "—" : `${(ms / 60_000).toFixed(1)} min`);
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ");

/** The human-readable copy of a grade, saved next to its JSON as grades/<n>.md. */
export function gradeMarkdown(g: Grade): string {
  const out: string[] = [];
  out.push(`# ${g.scenarioTitle}: grade ${g.n}`, "");
  out.push(
    `- Session: ${g.sessionId} (${g.session.mode} mode${g.session.state === "abandoned" ? ", abandoned" : ""})`
  );
  out.push(`- Graded: ${g.createdAt} by ${g.graderModel ?? "no model"}`);
  out.push(`- Status: ${g.status}${g.error ? ` (${g.error})` : ""}`);
  out.push(`- Overall: ${g.overall === null ? "none" : `${g.overall.toFixed(2)} / 5`}`, "");
  if (g.summary) out.push(g.summary, "");

  if (g.dimensions) {
    out.push("## Rubric", "", "| Dimension | Score | AI | Notes |", "|---|---|---|---|");
    for (const id of RUBRIC_DIMENSIONS) {
      const d = g.dimensions[id];
      out.push(
        `| ${DIMENSION_LABELS[id]} | ${d.final === null ? "N/A" : d.final.toFixed(1)} | ${d.ai ?? "—"} | ${cell(d.adjustments.join(" "))} |`
      );
    }
    out.push("");
    for (const id of RUBRIC_DIMENSIONS) {
      const d = g.dimensions[id];
      out.push(
        `### ${DIMENSION_LABELS[id]}`,
        "",
        d.evidence,
        "",
        `Suggestion: ${d.suggestion}`,
        ""
      );
    }
  }

  const c = g.output.comparison;
  out.push("## Output accuracy", "");
  if (g.output.snapshot?.note) out.push(g.output.snapshot.note, "");
  if (c.error) out.push(`Not scored: ${c.error}`, "");
  else {
    out.push(
      `- Matched: precision ${pct(c.scores.precision)}, recall ${pct(c.scores.recall)}, F1 ${pct(c.scores.f1)}`,
      `- Keys only: precision ${pct(c.keyOnly.precision)}, recall ${pct(c.keyOnly.recall)}, F1 ${pct(c.keyOnly.f1)}`,
      `- Expected ${c.expectedCount}, got ${c.actualCount}, matched ${c.matchedCount}`,
      ""
    );
  }

  out.push("## Numbers", "");
  if (g.numbers.status === "pending") out.push("Pending: needs the AI review.", "");
  else if (g.numbers.claims.length === 0) out.push("No numeric claims found.", "");
  else {
    out.push("| Source | Quote | Status | Why |", "|---|---|---|---|");
    for (const claim of g.numbers.claims) {
      out.push(
        `| ${claim.source} | ${cell(claim.quote)} | ${claim.status} | ${cell(claim.explanation)} |`
      );
    }
    out.push("");
  }

  if (g.unreliable?.enabled) {
    out.push("## Assistant errors (unreliable mode)", "");
    if (g.unreliable.injections.length === 0) out.push("No errors were injected this session.", "");
    for (const j of g.unreliable.injections) {
      out.push(
        `- Answer #${j.answerIndex + 1} ("${j.question}"): showed ${j.naiveValue}, honest ${j.honestValue}${j.factId ? ` (${j.factId})` : ""}. **${j.ruling}**: ${j.explanation}`
      );
    }
    out.push("");
  }

  const p = g.process;
  out.push("## Process", "");
  out.push(
    `- Hidden facts disclosed: ${p.facts.filter((f) => f.disclosed).length} of ${p.facts.length}`
  );
  out.push(`- Runs: ${p.runs.total} (${p.runs.succeeded} succeeded)`);
  out.push(
    `- Code from the coach: ${p.coach.coachLines} of ${p.coach.totalLines} lines (${pct(p.coach.share)})`
  );
  out.push(
    `- Part 1: ${minutes(p.time.part1.workedMs)} worked, ${minutes(p.time.part1.aiWaitMs)} AI wait`
  );
  out.push(
    `- Part 2: ${minutes(p.time.part2.workedMs)} worked, ${minutes(p.time.part2.aiWaitMs)} AI wait`,
    ""
  );

  out.push(
    "## Reviewed code",
    "",
    g.reviewedCode.note,
    "",
    "```python",
    g.reviewedCode.code,
    "```",
    ""
  );
  return out.join("\n");
}
