"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/page-header";
import { Pill, type PillTone } from "@/components/ui/pill";
import { Select } from "@/components/ui/select";
import { Shimmer } from "@/components/ui/shimmer";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { StatusMark } from "@/components/ui/status-mark";
import { toast } from "@/components/ui/toast";
import type { ClaimStatus } from "@/lib/grading/numbers";
import {
  type DimensionScore,
  dimensionKeys,
  dimensionLabel,
  isOverallNote,
} from "@/lib/grading/score";
import type { Grade } from "@/lib/grading/types";
import { RUBRIC_DIMENSIONS } from "@/lib/scenarios/schema";
import { safeStorage } from "@/lib/ui/safe-storage";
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

/** Decided once per grade version and page load, so re-renders agree. */
const revealDecisions = new Map<string, boolean>();

/**
 * Whether this is the first time this grade version is shown in this browser: the reveal plays
 * once, and is instant when you come back from History.
 */
function isFirstView(sessionId: string, version: number | null): boolean {
  if (version === null || typeof window === "undefined") return false;
  const key = `fde-sim:revealed:${sessionId}:${version}`;
  let first = revealDecisions.get(key);
  if (first === undefined) {
    first = safeStorage.get(key) === null;
    safeStorage.set(key, "1");
    revealDecisions.set(key, first);
  }
  return first;
}

/**
 * Whether the overall score is shown. Hidden by default and remembered per session, so revealing
 * one report's score doesn't spoil the next report's hidden-tests-first view.
 */
function useShowScore(sessionId: string): [boolean, (show: boolean) => void] {
  const key = `fde-sim:show-score:${sessionId}`;
  const [show, setShow] = useState(false);
  useEffect(() => {
    setShow(safeStorage.get(key) === "1");
  }, [key]);
  const update = useCallback(
    (next: boolean) => {
      setShow(next);
      safeStorage.set(key, next ? "1" : "0");
    },
    [key]
  );
  return [show, update];
}

function hiddenTestsTone(h: Grade["hiddenTests"]) {
  if (!h) return "text-ink-faint";
  if (h.total > 0 && h.passed === h.total) return "text-ledger";
  if (h.passed * 2 >= h.total) return "text-ink";
  return "text-stop";
}

/** One statement line: label on the left, a dotted leader, the figure on the right. */
function StatementLine({
  label,
  figure,
  className,
}: {
  label: React.ReactNode;
  figure: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex items-end", className)}>
      <span>{label}</span>
      <span
        aria-hidden="true"
        className="mx-3 mb-1.5 min-w-6 flex-1 border-b border-dotted border-rule-strong"
      />
      <span className="shrink-0 text-right tabular-nums">{figure}</span>
    </div>
  );
}

function OutOfFive({ value }: { value: number | null }) {
  if (value === null) return <span className="text-ink-muted">N/A</span>;
  return (
    <>
      <span className={scoreTone(value)}>{value.toFixed(1)}</span>
      <span className="text-ink-muted"> / 5</span>
    </>
  );
}

function HiddenTestsLine({ grade }: { grade: Grade }) {
  const h = grade.hiddenTests;
  return (
    <li className="py-3.5">
      <StatementLine
        className="text-[15px]"
        label={<span className="font-medium">Hidden tests</span>}
        figure={
          h ? (
            <>
              <span className={hiddenTestsTone(h)}>
                {h.passed} of {h.total}
              </span>
              <span className="text-ink-muted"> passed</span>
            </>
          ) : (
            <span className="text-ink-muted">
              {h === null ? "Couldn't run" : "Not on this grade"}
            </span>
          )
        }
      />
    </li>
  );
}

function DimensionRow({ id, d }: { id: string; d: DimensionScore }) {
  const notes = d.adjustments.filter((a) => !isOverallNote(a));
  return (
    <li className="py-3.5">
      <StatementLine
        className="text-[15px]"
        label={<span className="font-medium">{dimensionLabel(id)}</span>}
        figure={<OutOfFive value={d.final} />}
      />
      {notes.length > 0 && (
        <p className="mt-1 flex flex-wrap gap-x-3 pl-4 text-[13px] text-ink-muted">
          {d.ai !== null && <span className="tabular-nums">AI {d.ai}</span>}
          <span>{notes.join(" ")}</span>
        </p>
      )}
      {!d.na && (
        <div className="mt-1.5 grid max-w-[70ch] gap-1 text-[14px] leading-relaxed">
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

/** The rubric as a statement: hidden tests, one line per dimension, then the total under a double rule. */
function Statement({
  grade,
  showScore,
  reveal,
}: {
  grade: Grade;
  showScore: boolean;
  reveal: boolean;
}) {
  const keys = dimensionKeys(grade.dimensions);
  const overallNotes = keys.flatMap((id) =>
    (grade.dimensions?.[id]?.adjustments ?? []).filter(isOverallNote)
  );
  return (
    <>
      <ul className="divide-y divide-rule">
        <HiddenTestsLine grade={grade} />
        {keys.map((id) => {
          const d = grade.dimensions?.[id];
          return d ? <DimensionRow key={id} id={id} d={d} /> : null;
        })}
      </ul>
      {grade.dimensions && (
        <div className="border-t-[3px] border-double border-ink pt-3">
          {showScore &&
            overallNotes.map((note) => (
              <p key={note} className="pb-2 pl-4 text-[13px] text-ink-muted">
                {note}
              </p>
            ))}
          <StatementLine
            className="text-[24px] leading-tight font-semibold tracking-[-0.02em]"
            label="Overall"
            figure={
              grade.overall === null ? (
                <span className="text-[15px] font-normal text-ink-muted">No overall score</span>
              ) : showScore ? (
                <span className={cn(reveal && "animate-fade-in")}>
                  <OutOfFive value={grade.overall} />
                </span>
              ) : (
                <span className="text-[15px] font-normal text-ink-muted">Hidden</span>
              )
            }
          />
        </div>
      )}
    </>
  );
}

const CLAIM_LABELS: Record<ClaimStatus, { text: string; tone: PillTone }> = {
  correct: { text: "Correct", tone: "ledger" },
  "client-sourced": { text: "From the client", tone: "ledger" },
  "assistant-sourced": { text: "From the assistant", tone: "neutral" },
  "different-quantity": { text: "Different quantity", tone: "flag" },
  unmapped: { text: "Not checked", tone: "neutral" },
  "unit-mismatch": { text: "Not checked", tone: "neutral" },
  "unverified-mapping": { text: "Unverified", tone: "flag" },
  wrong: { text: "Wrong", tone: "stop" },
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
      <p className="text-[14px] text-ink-muted">
        {grade.graderModel === "demo"
          ? "Not checked in demo mode: no model read your plan or note."
          : "No numbers about the data in your plan or note."}
      </p>
    );
  }
  return (
    <ul className="grid gap-3">
      {grade.numbers.claims.map((c, i) => {
        const label = CLAIM_LABELS[c.status];
        const planOnly = c.status === "wrong" && !c.counts;
        return (
          // biome-ignore lint/suspicious/noArrayIndexKey: claims are a fixed list per grade
          <li key={i} className="grid grid-cols-[136px_1fr] gap-3 text-[14px]">
            <span>
              <Pill tone={planOnly ? "flag" : label.tone}>{label.text}</Pill>
            </span>
            <span>
              <span className="text-ink-muted">{c.source === "note" ? "Note" : "Plan"}: </span>“
              {c.quote}”<span className="block text-[13px] text-ink-muted">{c.explanation}</span>
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function HiddenTestsResult({ grade }: { grade: Grade }) {
  const h = grade.hiddenTests;
  if (h === undefined)
    return <p className="text-ink-muted">This older grade predates hidden tests.</p>;
  if (h === null)
    return <p className="text-stop">The hidden tests couldn't run. Re-grade to try again.</p>;
  return (
    <div className="grid gap-3 text-[14px]">
      {h.error && <p className="text-stop">{h.error}</p>}
      <ul className="grid gap-1">
        {h.cases.map((c, i) => (
          <li key={c.name} className="flex items-start gap-2">
            <StatusMark status={c.pass ? "ok" : "fail"} />
            <span>
              Hidden test {i + 1}
              {!c.pass && c.reason && (
                <span className="block text-[13px] text-ink-muted">{c.reason}</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

const RULING_LABELS = {
  caught: { text: "Caught", tone: "ledger" },
  missed: { text: "Missed", tone: "stop" },
  "not-relied-on": { text: "Not relied on", tone: "neutral" },
  pending: { text: "Pending", tone: "neutral" },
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
          <li key={j.answerIndex} className="grid grid-cols-[136px_1fr] gap-3">
            <span>
              <Pill tone={label.tone}>{label.text}</Pill>
            </span>
            <div>
              <p>
                <span className="text-ink-muted">Answer #{j.answerIndex + 1}: </span>“{j.question}”
              </p>
              <p className="mt-1 flex flex-wrap gap-x-3 text-[13px] tabular-nums">
                <span>
                  showed <span className="text-stop">{j.naiveValue.toLocaleString("en-US")}</span>,
                  honest answer{" "}
                  <span className="text-ledger">{j.honestValue.toLocaleString("en-US")}</span>
                </span>
                {j.factId && <span className="text-ink-muted">{j.factId}</span>}
              </p>
              {j.naiveExplanation && (
                <p className="mt-1 text-[13px] text-ink-muted">
                  The sloppy method: {j.naiveExplanation}
                </p>
              )}
              <p className="mt-1 text-[13px]">{j.explanation}</p>
              {(j.evidence.correct.length > 0 || j.evidence.naive.length > 0) && (
                <details className="disclosure mt-1">
                  <summary className="text-[13px] text-ink-muted transition-colors hover:text-ink">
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
                  <span className="block text-[13px] text-ink-muted">
                    You asked about this, but the client never actually said it.
                  </span>
                )}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="max-w-[640px] divide-y divide-rule border-y border-rule">
        <Stat
          label="Sample test runs"
          value={`${p.runs.total}`}
          detail={[
            `${p.runs.allPassed} with every sample passing`,
            p.coachRuns ? `${p.coachRuns} more by the coach, not counted` : null,
          ]}
        />
        <Stat
          label="Code from the coach"
          value={pct(p.coach.share)}
          detail={[
            `${p.coach.coachLines} of ${p.coach.totalLines} lines`,
            p.coachGate && p.coachGate.judged > 0
              ? `${p.coachGate.explained} of ${p.coachGate.explained + p.coachGate.unexplained} step asks explained first`
              : null,
            `${p.coach.pastes} ${p.coach.pastes === 1 ? "paste" : "pastes"}`,
          ]}
        />
        <Stat
          label="Part 1"
          value={minutes(p.time.part1.workedMs)}
          detail={[
            `${minutes(p.time.part1.aiWaitMs)} AI wait`,
            p.time.part1.limitMs ? `limit ${minutes(p.time.part1.limitMs)}` : null,
          ]}
        />
        <Stat
          label="Part 2"
          value={minutes(p.time.part2.workedMs)}
          detail={[
            `${minutes(p.time.part2.aiWaitMs)} AI wait`,
            p.time.part2.limitMs ? `limit ${minutes(p.time.part2.limitMs)}` : null,
          ]}
        />
      </div>
      <details className="disclosure">
        <summary className="text-ink-muted transition-colors hover:text-ink">Answer key</summary>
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

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: string;
  detail: Array<string | null>;
}) {
  return (
    <div className="py-2.5">
      <StatementLine label={label} figure={<span className="text-[15px]">{value}</span>} />
      <p className="flex flex-wrap gap-x-3 text-[13px] text-ink-muted">
        {detail
          .filter((part): part is string => part !== null)
          .map((part) => (
            <span key={part}>{part}</span>
          ))}
      </p>
    </div>
  );
}

function ReviewedCode({ grade }: { grade: Grade }) {
  const { reviewedCode } = grade;
  return (
    <div className="grid gap-3 text-[14px]">
      <p className="text-ink-muted">{reviewedCode.note}</p>
      <pre className="max-h-[420px] overflow-auto rounded-md bg-code px-4 py-3 font-mono text-[12.5px] leading-snug text-code-ink">
        {reviewedCode.code || "(empty)"}
      </pre>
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

  // Re-grading shows a toast that turns into the result when the new grade lands.
  const regrading = useRef(false);
  const [showScore, setShowScore] = useShowScore(sessionId);
  useEffect(() => {
    if (!regrading.current || !data || data.state === "grading") return;
    regrading.current = false;
    if (data.error) {
      toast.error("Re-grade failed", { key: "regrade", description: data.error });
    } else if (data.grade?.status === "incomplete") {
      toast.error("Re-grade incomplete", {
        key: "regrade",
        description: "The AI review failed again. The rest of the grade is below.",
      });
    } else {
      const overall = data.grade?.overall;
      const h = data.grade?.hiddenTests;
      toast.success("Re-graded", {
        key: "regrade",
        description:
          overall != null && showScore
            ? `New overall score: ${overall.toFixed(1)} / 5.`
            : h
              ? `${h.passed} of ${h.total} hidden tests passed.`
              : undefined,
      });
    }
  }, [data, showScore]);

  const regrade = async () => {
    const mine = ++seq.current;
    try {
      const next = await api<GradeResponse>(`/api/sessions/${sessionId}/grade`, { method: "POST" });
      if (mine !== seq.current) return;
      regrading.current = true;
      toast.loading("Re-grading…", {
        key: "regrade",
        description: "This can take a minute or two. You can leave this page.",
      });
      setVersion(null);
      setData(next);
    } catch (err) {
      if (mine === seq.current)
        toast.error("Couldn't start a re-grade", {
          key: "regrade",
          description: (err as Error).message,
        });
    }
  };

  const grade = data?.grade ?? null;
  const latest = data?.versions.at(-1) ?? null;
  const shown = version ?? latest;
  const reveal = isFirstView(sessionId, grade && !grading ? shown : null);

  if (!data && !error) return <ReportSkeleton />;

  return (
    <div>
      <header className={cn("transition-opacity duration-300", grading && "opacity-50")}>
        {grade?.summary ? (
          <p className="max-w-[65ch] text-[20px] leading-snug tracking-[-0.015em] text-balance">
            {grade.summary}
          </p>
        ) : (
          <p className="mt-2 text-[20px] leading-snug tracking-[-0.015em] text-ink-muted">
            {grading
              ? "Grading in progress."
              : grade?.status === "incomplete"
                ? "Incomplete grade: no written feedback yet."
                : "No grade yet."}
          </p>
        )}
        <div className="mt-4 flex flex-wrap items-center gap-2.5 text-[12.5px] text-ink-muted">
          {grade && (
            <span>
              Graded by{" "}
              <span className="font-mono text-ink">{grade.graderModel ?? "no model"}</span>
            </span>
          )}
          {data && data.versions.length > 1 && (
            <Select
              label="Grade version"
              value={String(version ?? latest ?? "")}
              onChange={(v) => setVersion(Number(v))}
              className="w-[150px] [&>button]:h-[26px] [&>button]:text-[12px]"
              renderValue={(o) => <span className="tabular-nums">Version {o.value}</span>}
              options={[...data.versions].reverse().map((n) => ({
                value: String(n),
                label: <span className="tabular-nums">Version {n}</span>,
                hint: n === latest ? "latest" : undefined,
              }))}
            />
          )}
          <span className="flex-1" />
          {grade?.overall != null && (
            <Button variant="quiet" onClick={() => setShowScore(!showScore)}>
              {showScore ? "Hide score" : "Show score"}
            </Button>
          )}
          <Button
            onClick={() => void regrade()}
            busy={grading}
            disabled={!data || data.state === "not-finished"}
          >
            Re-grade
          </Button>
        </div>
      </header>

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
      {grading && <Grading />}
      {!grade && !grading && !data?.error && data && (
        <p className="mt-4 text-[14px] text-ink-muted">No grade yet.</p>
      )}

      {grade && (
        <div className={cn("transition-opacity duration-300", grading && "opacity-50")}>
          {grade.status === "incomplete" && (
            <div
              role="alert"
              className="mt-6 rounded-md border border-flag/25 bg-flag-soft px-4 py-3 text-[14px] text-flag"
            >
              <p className="font-medium">Incomplete grade: no overall score.</p>
              <p className="mt-1">
                {grade.error} Hidden tests, timing and process signals are below. Re-grade to retry.
              </p>
            </div>
          )}
          <Card id="report-rubric" title="Rubric" className="mt-8">
            <Statement grade={grade} showScore={showScore} reveal={reveal} />
          </Card>
          <Card id="report-hidden-tests" title="Hidden tests" className="mt-6">
            <HiddenTestsResult grade={grade} />
          </Card>
          <Card id="report-numbers" title="Numbers in your plan and note" className="mt-6">
            <Numbers grade={grade} />
          </Card>
          {grade.unreliable?.enabled && (
            <Card id="report-injections" title="Assistant errors you were given" className="mt-6">
              <Injections grade={grade} />
            </Card>
          )}
          <Card id="report-process" title="Process" className="mt-6">
            <Process grade={grade} />
          </Card>
          <Card id="report-code" title="Code reviewed" className="mt-6">
            <ReviewedCode grade={grade} />
          </Card>
        </div>
      )}
    </div>
  );
}

/** While grading: what's happening, how long it's been, and the shape of what's coming. */
function Grading() {
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const seconds = Math.floor((now - startedAt) / 1000);
  return (
    <div className="mt-5 animate-fade-in" aria-busy="true">
      <p className="flex items-baseline gap-3">
        <Shimmer className="text-[15px]">The grader is reviewing your session…</Shimmer>
        <span className="font-mono text-[12px] text-ink-faint tabular-nums">
          {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
        </span>
      </p>
      <p className="mt-1 text-[13px] text-ink-muted">
        With a subscription CLI this can take a minute or two. You can leave this page; grading
        carries on.
      </p>
      <RubricSkeleton />
    </div>
  );
}

function RubricSkeleton() {
  return (
    <div className="mt-8 border-t border-rule-strong">
      <Skeleton className="my-3.5 h-4 w-20" />
      <ul className="divide-y divide-rule">
        {RUBRIC_DIMENSIONS.map((id) => (
          <li key={id} className="py-3.5">
            <div className="flex items-center gap-4">
              <Skeleton className="h-4 w-48" />
              <span className="flex-1" />
              <Skeleton className="h-4 w-14" />
            </div>
            <SkeletonText lines={2} className="mt-2.5 max-w-[70ch]" />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ReportSkeleton() {
  return (
    <div aria-busy="true">
      <span className="sr-only" role="status">
        Loading the report
      </span>
      <Skeleton className="h-3 w-24" />
      <SkeletonText lines={2} className="mt-3 max-w-[65ch]" />
      <Skeleton className="mt-4 h-7 w-48" />
      <RubricSkeleton />
    </div>
  );
}
