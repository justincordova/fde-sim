import { dimensionKeys, dimensionLabel } from "./score";
import type { Grade } from "./types";

const pct = (n: number) => `${Math.round(n * 100)}%`;
const minutes = (ms: number | null) => (ms === null ? "—" : `${(ms / 60_000).toFixed(1)} min`);
const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n+/g, " ");
/** A backtick fence longer than any backtick run in the code, so the code can't close it. */
export const codeFence = (code: string) =>
  "`".repeat(Math.max(3, ...(code.match(/`+/g) ?? []).map((run) => run.length + 1)));

/** The human-readable copy of a grade, saved next to its JSON as grades/<n>.md. */
export function gradeMarkdown(g: Grade): string {
  const out: string[] = [];
  out.push(`# ${g.scenarioTitle}: grade ${g.n}`, "");
  out.push(
    `- Session: ${g.sessionId} (${g.session.mode} mode${g.session.state === "abandoned" ? ", abandoned" : ""})`
  );
  out.push(`- Graded: ${g.createdAt} by ${g.graderModel ?? "no model"}`);
  out.push(`- Status: ${g.status}${g.error ? ` (${g.error})` : ""}`);
  if (g.hiddenTests)
    out.push(`- Hidden tests: ${g.hiddenTests.passed} of ${g.hiddenTests.total} passed`);
  out.push(`- Overall: ${g.overall === null ? "none" : `${g.overall.toFixed(2)} / 5`}`, "");
  if (g.summary) out.push(g.summary, "");

  if (g.dimensions) {
    out.push("## Rubric", "", "| Dimension | Score | AI | Notes |", "|---|---|---|---|");
    const ids = dimensionKeys(g.dimensions);
    for (const id of ids) {
      const d = g.dimensions[id];
      if (!d) continue;
      out.push(
        `| ${dimensionLabel(id)} | ${d.final === null ? "N/A" : d.final.toFixed(1)} | ${d.ai ?? "—"} | ${cell(d.adjustments.join(" "))} |`
      );
    }
    out.push("");
    for (const id of ids) {
      const d = g.dimensions[id];
      if (!d) continue;
      out.push(`### ${dimensionLabel(id)}`, "", d.evidence, "", `Suggestion: ${d.suggestion}`, "");
    }
  }

  const h = g.hiddenTests;
  out.push("## Hidden tests", "");
  if (!h) out.push("Not run.", "");
  else {
    out.push(`${h.passed} of ${h.total} hidden tests passed.`, "");
    if (h.error) out.push(h.error, "");
    for (const c of h.cases)
      out.push(`- ${c.name}: ${c.pass ? "pass" : `fail (${cell(c.reason ?? "no reason")})`}`);
    out.push("");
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
        `- Answer #${j.answerIndex + 1} ("${cell(j.question)}"): showed ${j.naiveValue}, honest ${j.honestValue}${j.factId ? ` (${j.factId})` : ""}. **${j.ruling}**: ${cell(j.explanation)}`
      );
    }
    out.push("");
  }

  const p = g.process;
  out.push("## Process", "");
  out.push(
    `- Hidden facts disclosed: ${p.facts.filter((f) => f.disclosed).length} of ${p.facts.length}`
  );
  out.push(
    `- Sample test runs: ${p.runs.total} (${p.runs.allPassed} with every sample passing)${p.coachRuns ? `; ${p.coachRuns} more by the coach` : ""}`
  );
  if (p.coachGate && p.coachGate.judged > 0)
    out.push(
      `- Coach asks: ${p.coachGate.explained} explained the step first, ${p.coachGate.unexplained} didn't, ${p.coachGate.general} general`
    );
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
    "## server.py",
    "",
    g.reviewedCode.note,
    "",
    `${codeFence(g.reviewedCode.code)}python`,
    g.reviewedCode.code,
    codeFence(g.reviewedCode.code),
    ""
  );
  return out.join("\n");
}
