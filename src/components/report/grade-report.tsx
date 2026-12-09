"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { ClaimStatus } from "@/lib/grading/numbers";
import { type DimensionScore, DIMENSION_LABELS as LABELS } from "@/lib/grading/score";
import type { Grade } from "@/lib/grading/types";
import { RUBRIC_DIMENSIONS, type RubricDimension } from "@/lib/scenarios/schema";
import { api } from "@/utils/api-client";
import { cn } from "@/utils/cn";

interface GradeResponse {
  state: "not-finished" | "grading" | "ready" | "none";
  versions: number[];
  grade: Grade | null;
  error: string | null;
}

const POLL_MS = 3000;
const pct = (n: number) => `${Math.round(n * 100)}%`;
const minutes = (ms: number | null) => (ms === null ? "—" : `${(ms / 60_000).toFixed(1)} min`);

function scoreTone(score: number | null) {
  if (score === null) return "text-ink-faint";
  if (score >= 3.5) return "text-ledger";
  if (score >= 2.5) return "text-ink";
  return "text-stop";
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-12">
      <h2 className="border-b border-rule pb-2 text-[17px] font-semibold tracking-tight">
        {title}
      </h2>
      <div className="mt-4">{children}</div>
    </section>
  );
}

function ScoreBar({ value }: { value: number | null }) {
  return (
    <span className="flex gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((tick) => (
        <span
          key={tick}
          className={cn(
            "h-1.5 w-5 rounded-full",
            value !== null && value >= tick - 0.25 ? "bg-ink" : "bg-rule"
          )}
        />
      ))}
    </span>
  );
}

function DimensionRow({ id, d }: { id: RubricDimension; d: DimensionScore }) {
  return (
    <li className="border-b border-rule py-4 last:border-b-0">
      <div className="flex items-baseline gap-4">
        <span className="flex-1 text-[15px] font-medium">{LABELS[id]}</span>
        <ScoreBar value={d.final} />
        <span
          className={cn("w-12 text-right font-mono text-[18px] tabular-nums", scoreTone(d.final))}
        >
          {d.final === null ? "N/A" : d.final.toFixed(1)}
        </span>
      </div>
      {d.adjustments.length > 0 && (
        <p className="mt-1 text-[13px] text-ink-muted">
          {d.ai !== null && <span className="font-mono">AI {d.ai} · </span>}
          {d.adjustments.join(" ")}
        </p>
      )}
      {!d.na && (
        <div className="mt-2 grid gap-2 text-[14px] leading-relaxed md:grid-cols-2 md:gap-6">
          <p className="text-ink-muted">{d.evidence}</p>
          <p>
            <span className="font-medium">Try: </span>
            {d.suggestion}
          </p>
        </div>
      )}
    </li>
  );
}

const CLAIM_LABELS: Record<ClaimStatus, { text: string; className: string }> = {
  correct: { text: "Correct", className: "bg-ledger-soft text-ledger" },
  "client-sourced": { text: "From the client", className: "bg-ledger-soft text-ledger" },
  "assistant-sourced": { text: "From the assistant", className: "bg-paper text-ink-muted" },
  "different-quantity": { text: "Different quantity", className: "bg-flag-soft text-flag" },
  unmapped: { text: "Not checked", className: "bg-paper text-ink-muted" },
  "unit-mismatch": { text: "Not checked", className: "bg-paper text-ink-muted" },
  "unverified-mapping": { text: "Unverified", className: "bg-flag-soft text-flag" },
  wrong: { text: "Wrong", className: "bg-stop-soft text-stop" },
};

function Numbers({ grade }: { grade: Grade }) {
  if (grade.numbers.status === "pending") {
    return (
      <p className="text-[14px] text-ink-muted">
        Pending: the number check needs the AI review. Re-grade to retry.
      </p>
    );
  }
  if (grade.numbers.claims.length === 0) {
    return (
      <p className="text-[14px] text-ink-muted">No numbers about the data in your plan or note.</p>
    );
  }
  return (
    <ul className="grid gap-3">
      {grade.numbers.claims.map((c, i) => {
        const label = CLAIM_LABELS[c.status];
        const planOnly = c.status === "wrong" && !c.counts;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: claims are a fixed list per grade
          <li key={i} className="grid grid-cols-[110px_1fr] gap-3 text-[14px]">
            <span>
              <span
                className={cn(
                  "inline-block rounded px-1.5 py-0.5 text-[12px] font-medium",
                  planOnly ? "bg-flag-soft text-flag" : label.className
                )}
              >
                {label.text}
              </span>
            </span>
            <span>
              <span className="text-ink-faint">{c.source === "note" ? "Note" : "Plan"}: </span>“
              {c.quote}”<span className="block text-[13px] text-ink-muted">{c.explanation}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function Output({ grade }: { grade: Grade }) {
  const c = grade.output.comparison;
  return (
    <div className="grid gap-3 text-[14px]">
      {grade.output.snapshot?.note && <p className="text-flag">{grade.output.snapshot.note}</p>}
      {c.error ? (
        <p className="text-stop">Scored zero: {c.error}</p>
      ) : (
        <>
          <dl className="grid grid-cols-2 gap-x-8 gap-y-1 font-mono text-[13px] sm:grid-cols-4">
            <div>
              <dt className="font-sans text-ink-faint">F1</dt>
              <dd className="text-[20px]">{pct(c.scores.f1)}</dd>
            </div>
            <div>
              <dt className="font-sans text-ink-faint">Precision</dt>
              <dd className="text-[20px]">{pct(c.scores.precision)}</dd>
            </div>
            <div>
              <dt className="font-sans text-ink-faint">Recall</dt>
              <dd className="text-[20px]">{pct(c.scores.recall)}</dd>
            </div>
            <div>
              <dt className="font-sans text-ink-faint">Keys only F1</dt>
              <dd className="text-[20px]">{pct(c.keyOnly.f1)}</dd>
            </div>
          </dl>
          <p className="text-ink-muted">
            Expected {c.expectedCount} {c.mode === "group" ? "groups" : "rows"}, you wrote{" "}
            {c.actualCount}, and {c.matchedCount} matched
            {c.correctlyGroupedKeys !== null
              ? ` (${c.correctlyGroupedKeys} records grouped correctly)`
              : ""}
            .
            {c.keyOnly.f1 > c.scores.f1 &&
              " Some keys were right but their values weren't, which points to a value bug rather than a matching bug."}
          </p>
          {c.notes.map((n) => (
            <p key={n} className="text-ink-muted">
              {n}
            </p>
          ))}
          <Examples title="Missed" items={c.missing} />
          <Examples title="Extra" items={c.extra} />
          {c.valueMismatches.length > 0 && (
            <Examples
              title="Wrong values"
              items={c.valueMismatches.map(
                (m) => `${m.key}: ${m.column} expected ${m.expected}, got ${m.actual}`
              )}
            />
          )}
        </>
      )}
    </div>
  );
}

function Examples({ title, items }: { title: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <details>
      <summary className="cursor-pointer text-ink-muted hover:text-ink">
        {title} (examples, up to 10)
      </summary>
      <ul className="mt-1 grid gap-0.5 font-mono text-[12.5px]">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </details>
  );
}

const RULING_LABELS = {
  caught: { text: "Caught", className: "bg-ledger-soft text-ledger" },
  missed: { text: "Missed", className: "bg-stop-soft text-stop" },
  "not-relied-on": { text: "Not relied on", className: "bg-paper text-ink-muted" },
  pending: { text: "Pending", className: "bg-paper text-ink-muted" },
} as const;

function Injections({ grade }: { grade: Grade }) {
  const injections = grade.unreliable?.injections ?? [];
  if (injections.length === 0) {
    return (
      <p className="text-[14px] text-ink-muted">
        No errors were injected this session: none of your questions got a single-number answer that
        a sloppy method would have gotten differently, or the dice didn't land.
      </p>
    );
  }
  return (
    <ul className="grid gap-5 text-[14px]">
      {injections.map((j) => {
        const label = RULING_LABELS[j.ruling];
        return (
          <li key={j.answerIndex} className="grid grid-cols-[110px_1fr] gap-3">
            <span>
              <span
                className={cn(
                  "inline-block rounded px-1.5 py-0.5 text-[12px] font-medium",
                  label.className
                )}
              >
                {label.text}
              </span>
            </span>
            <div>
              <p>
                <span className="text-ink-faint">Answer #{j.answerIndex + 1}: </span>“{j.question}”
              </p>
              <p className="mt-1 font-mono text-[13px]">
                showed <span className="text-stop">{j.naiveValue.toLocaleString("en-US")}</span>,
                honest answer{" "}
                <span className="text-ledger">{j.honestValue.toLocaleString("en-US")}</span>
                {j.factId && <span className="text-ink-faint"> · {j.factId}</span>}
              </p>
              {j.naiveExplanation && (
                <p className="mt-1 text-[13px] text-ink-muted">
                  The sloppy method: {j.naiveExplanation}
                </p>
              )}
              <p className="mt-1 text-[13px]">{j.explanation}</p>
              {(j.evidence.correct.length > 0 || j.evidence.naive.length > 0) && (
                <details className="mt-1">
                  <summary className="cursor-pointer text-[13px] text-ink-muted hover:text-ink">
                    Evidence
                  </summary>
                  <ul className="mt-1 grid gap-0.5 text-[12.5px]">
                    {j.evidence.correct.map((e, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: evidence lines can repeat
                      <li key={`c-${i}`} className="text-ledger">
                        ✓ {e}
                      </li>
                    ))}
                    {j.evidence.naive.map((e, i) => (
                      // biome-ignore lint/suspicious/noArrayIndexKey: evidence lines can repeat
                      <li key={`n-${i}`} className="text-stop">
                        ✕ {e}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function Process({ grade }: { grade: Grade }) {
  const p = grade.process;
  const disclosed = p.facts.filter((f) => f.disclosed).length;
  return (
    <div className="grid gap-6 text-[14px]">
      <div>
        <p>
          <span className="font-medium">
            Hidden facts discovered: {disclosed} of {p.facts.length}
          </span>
        </p>
        <ul className="mt-2 grid gap-1.5">
          {p.facts.map((f) => (
            <li key={f.id} className="flex gap-2">
              <span className={f.disclosed ? "text-ledger" : "text-ink-faint"} aria-hidden="true">
                {f.disclosed ? "✓" : "·"}
              </span>
              <span className={f.disclosed ? "" : "text-ink-muted"}>
                {f.content}
                {f.qualifiedOnly && (
                  <span className="block text-[12.5px] text-ink-faint">
                    You asked about this, but the client never actually said it.
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <dl className="grid grid-cols-2 gap-x-8 gap-y-3 sm:grid-cols-4">
        <Stat label="Runs" value={`${p.runs.total}`} detail={`${p.runs.succeeded} succeeded`} />
        <Stat
          label="Code from the coach"
          value={pct(p.coach.share)}
          detail={`${p.coach.coachLines} of ${p.coach.totalLines} lines · ${p.coach.inserts} inserts, ${p.coach.pastes} pastes`}
        />
        <Stat
          label="Part 1"
          value={minutes(p.time.part1.workedMs)}
          detail={`${minutes(p.time.part1.aiWaitMs)} AI wait${p.time.part1.limitMs ? ` · limit ${minutes(p.time.part1.limitMs)}` : ""}`}
        />
        <Stat
          label="Part 2"
          value={minutes(p.time.part2.workedMs)}
          detail={`${minutes(p.time.part2.aiWaitMs)} AI wait${p.time.part2.limitMs ? ` · limit ${minutes(p.time.part2.limitMs)}` : ""}`}
        />
      </dl>
      <details>
        <summary className="cursor-pointer text-ink-muted hover:text-ink">Answer key</summary>
        <ul className="mt-2 grid gap-0.5 font-mono text-[12.5px]">
          {grade.answerKey.map((f) => (
            <li key={f.name}>
              {f.name}: {f.value.toLocaleString("en-US")} {f.unit}
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

function Stat({ label, value, detail }: { label: string; value: string; detail: string }) {
  return (
    <div>
      <dt className="text-[13px] text-ink-faint">{label}</dt>
      <dd className="font-mono text-[20px] tabular-nums">{value}</dd>
      <dd className="text-[12.5px] text-ink-muted">{detail}</dd>
    </div>
  );
}

function ReviewedCode({ grade }: { grade: Grade }) {
  const { reviewedCode } = grade;
  return (
    <div className="grid gap-3 text-[14px]">
      <p className="text-ink-muted">{reviewedCode.note}</p>
      <pre className="max-h-[420px] overflow-auto rounded-md bg-ink px-4 py-3 font-mono text-[12.5px] leading-snug text-paper">
        {reviewedCode.code || "(empty)"}
      </pre>
      {reviewedCode.laterEdits && (
        <details>
          <summary className="cursor-pointer text-ink-muted hover:text-ink">
            Changes made after the reviewed run
          </summary>
          <pre className="mt-2 max-h-[320px] overflow-auto rounded-md border border-rule bg-sheet px-4 py-3 font-mono text-[12.5px] leading-snug">
            {reviewedCode.laterEdits.map((line, i) => (
              <span
                // biome-ignore lint/suspicious/noArrayIndexKey: diff lines have no identity
                key={i}
                className={cn(
                  "block",
                  line.op === "+" && "bg-ledger-soft text-ledger",
                  line.op === "-" && "bg-stop-soft text-stop"
                )}
              >
                {line.op} {line.text}
              </span>
            ))}
          </pre>
        </details>
      )}
    </div>
  );
}

export function GradeReport({ sessionId }: { sessionId: string }) {
  const [data, setData] = useState<GradeResponse | null>(null);
  const [version, setVersion] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Responses can arrive out of order (a poll answered after a re-grade): only the newest applies.
  const seq = useRef(0);

  const load = useCallback(async () => {
    const mine = ++seq.current;
    try {
      const query = version === null ? "" : `?n=${version}`;
      const next = await api<GradeResponse>(`/api/sessions/${sessionId}/grade${query}`);
      if (mine !== seq.current) return;
      setData(next);
      setError(null);
    } catch (err) {
      if (mine === seq.current) setError((err as Error).message);
    }
  }, [sessionId, version]);

  useEffect(() => {
    void load();
  }, [load]);

  const grading = data?.state === "grading";
  useEffect(() => {
    if (!grading) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [grading, load]);

  const regrade = async () => {
    const mine = ++seq.current;
    try {
      const next = await api<GradeResponse>(`/api/sessions/${sessionId}/grade`, { method: "POST" });
      if (mine !== seq.current) return;
      setVersion(null);
      setData(next);
    } catch (err) {
      if (mine === seq.current) setError((err as Error).message);
    }
  };

  const grade = data?.grade ?? null;
  const latest = data?.versions.at(-1) ?? null;

  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-6 border-b border-rule pb-6">
        <div>
          <p className="text-[13px] text-ink-faint">Overall</p>
          <p
            className={cn(
              "font-mono text-[44px] leading-none font-medium tabular-nums",
              scoreTone(grade?.overall ?? null)
            )}
          >
            {grade?.overall != null ? grade.overall.toFixed(1) : "—"}
            <span className="text-[20px] text-ink-faint"> / 5</span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-[13px] text-ink-muted">
          {grade && (
            <span>
              Graded by <span className="font-mono">{grade.graderModel ?? "no model"}</span>
            </span>
          )}
          {data && data.versions.length > 1 && (
            <label className="flex items-center gap-1.5">
              Version
              <select
                value={version ?? latest ?? ""}
                onChange={(e) => setVersion(Number(e.target.value))}
                className="rounded border border-rule-strong bg-sheet px-1.5 py-0.5 font-mono"
              >
                {data.versions.map((n) => (
                  <option key={n} value={n}>
                    {n}
                    {n === latest ? " (latest)" : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Button
            onClick={() => void regrade()}
            disabled={!data || grading || data.state === "not-finished"}
          >
            {grading ? "Grading…" : "Re-grade"}
          </Button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-4 text-[14px] text-stop">
          {error}
        </p>
      )}
      {data?.error && !grading && (
        <p role="alert" className="mt-4 text-[14px] text-stop">
          Grading failed: {data.error}
        </p>
      )}
      {grading && (
        <p className="mt-4 text-[14px] text-ink-muted" aria-live="polite">
          The grader is reviewing your session. With a subscription CLI this can take a minute or
          two.
        </p>
      )}
      {!grade && !grading && !data?.error && data && (
        <p className="mt-4 text-[14px] text-ink-muted">No grade yet.</p>
      )}

      {grade && (
        <>
          {grade.status === "incomplete" && (
            <div
              role="alert"
              className="mt-6 rounded-md bg-flag-soft px-4 py-3 text-[14px] text-flag"
            >
              <p className="font-medium">Incomplete grade: no overall score.</p>
              <p className="mt-1">
                {grade.error} Output accuracy, timing and process signals are below. Re-grade to
                retry the AI review.
              </p>
            </div>
          )}
          {grade.summary && (
            <p className="mt-6 max-w-[70ch] text-[15px] leading-relaxed">{grade.summary}</p>
          )}
          {grade.dimensions && (
            <Section title="Rubric">
              <ul>
                {RUBRIC_DIMENSIONS.map((id) => (
                  <DimensionRow
                    key={id}
                    id={id}
                    d={(grade.dimensions as Record<RubricDimension, DimensionScore>)[id]}
                  />
                ))}
              </ul>
            </Section>
          )}
          <Section title="Output accuracy">
            <Output grade={grade} />
          </Section>
          <Section title="Numbers in your plan and note">
            <Numbers grade={grade} />
          </Section>
          {grade.unreliable?.enabled && (
            <Section title="Assistant errors you were given">
              <Injections grade={grade} />
            </Section>
          )}
          <Section title="Process">
            <Process grade={grade} />
          </Section>
          <Section title="Code reviewed">
            <ReviewedCode grade={grade} />
          </Section>
        </>
      )}
    </div>
  );
}
