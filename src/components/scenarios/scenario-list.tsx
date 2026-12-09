"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { type Status, StatusMark } from "@/components/ui/status-mark";
import { api } from "@/utils/api-client";
import { GenerateScenario } from "./generate-scenario";

interface ScenarioItem {
  id: string;
  title: string;
  domain: string | null;
  difficulty: "easy" | "medium" | "hard" | null;
  summary: string | null;
  persona: { name: string; title: string; company: string } | null;
  timers: { part1Minutes: number; part2Minutes: number } | null;
  status: {
    seed: "seed" | "modified-seed" | "not-seed";
    review: "verified" | "unverified";
    hash: string;
    playable: boolean;
    generating: boolean;
    loadError: string | null;
    validation: { result: "passed" | "failed"; mode: string; errors: string[]; at: string } | null;
  };
}

interface ListResponse {
  scenarios: ScenarioItem[];
  validation: {
    running: boolean;
    current: string | null;
    pending: string[];
    infraError: string | null;
  };
}

const POLL_MS = 2000;

function describeStatus(item: ScenarioItem, validating: boolean): { status: Status; text: string } {
  if (item.status.generating) return { status: "pending", text: "Being generated…" };
  if (validating) return { status: "pending", text: "Validating…" };
  if (item.status.loadError) return { status: "fail", text: "Can't be loaded" };
  if (!item.status.validation) return { status: "pending", text: "Not validated yet" };
  if (item.status.validation.result === "failed")
    return { status: "fail", text: "Failed validation" };
  if (item.status.seed === "modified-seed") return { status: "warn", text: "Modified seed" };
  if (item.status.review === "unverified") return { status: "warn", text: "Ready, unverified" };
  return { status: "ok", text: "Ready" };
}

function ScenarioRow({
  item,
  validating,
  onRevalidate,
  onVerify,
}: {
  item: ScenarioItem;
  validating: boolean;
  onRevalidate: () => void;
  onVerify: () => void;
}) {
  const { status, text } = describeStatus(item, validating);
  const errors = item.status.loadError
    ? [item.status.loadError]
    : (item.status.validation?.errors ?? []);
  const canVerify =
    item.status.seed === "not-seed" &&
    item.status.review === "unverified" &&
    item.status.validation?.result === "passed";

  return (
    <li className="grid grid-cols-[1fr_260px] gap-10 py-7">
      <div className="min-w-0">
        <div className="flex items-baseline gap-3">
          <h2 className="text-[19px] font-semibold tracking-tight">{item.title}</h2>
          {item.status.seed === "seed" && <span className="text-[13px] text-ink-faint">Seed</span>}
        </div>
        {item.summary && (
          <p className="mt-1.5 max-w-[68ch] text-[15px] leading-relaxed text-ink-muted">
            {item.summary}
          </p>
        )}
        <dl className="mt-3 flex flex-wrap gap-x-8 gap-y-1 text-[13px]">
          {item.persona && (
            <div className="flex gap-1.5">
              <dt className="text-ink-faint">Client</dt>
              <dd>
                {item.persona.name}, {item.persona.title}, {item.persona.company}
              </dd>
            </div>
          )}
          {item.domain && (
            <div className="flex gap-1.5">
              <dt className="text-ink-faint">Area</dt>
              <dd>{item.domain}</dd>
            </div>
          )}
          {item.difficulty && (
            <div className="flex gap-1.5">
              <dt className="text-ink-faint">Difficulty</dt>
              <dd className="capitalize">{item.difficulty}</dd>
            </div>
          )}
          {item.timers && (
            <div className="flex gap-1.5">
              <dt className="text-ink-faint">Default timers</dt>
              <dd className="font-mono">
                {item.timers.part1Minutes} + {item.timers.part2Minutes} min
              </dd>
            </div>
          )}
        </dl>
        {errors.length > 0 && !validating && (
          <details className="mt-4 max-w-[80ch] rounded-md bg-stop-soft px-4 py-3 text-[13px] text-stop">
            <summary className="cursor-pointer font-medium">
              {errors.length} problem{errors.length > 1 ? "s" : ""} found
            </summary>
            <ul className="mt-2 grid gap-1.5 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </details>
        )}
        {item.status.seed === "not-seed" &&
          item.status.review === "unverified" &&
          !item.status.generating &&
          !item.status.loadError && <ReviewChecklist id={item.id} />}
        {item.status.seed === "modified-seed" && (
          <p className="mt-3 text-[13px] text-flag">
            This seed was edited, so it's no longer trusted. Restore it with{" "}
            <code className="font-mono">git checkout scenarios/{item.id}</code>.
          </p>
        )}
      </div>

      <div className="flex flex-col items-end gap-3 pt-1">
        <span className="flex items-center gap-2 text-[14px] font-medium">
          <StatusMark status={status} />
          {text}
        </span>
        <div className="flex gap-2">
          {item.status.playable && !validating && (
            <Link
              href={`/scenarios/${item.id}`}
              className="inline-flex items-center rounded-md bg-ledger px-3.5 py-1.5 text-[14px] font-medium text-white hover:bg-ledger-strong"
            >
              Start
            </Link>
          )}
          {canVerify && <Button onClick={onVerify}>Mark verified</Button>}
          <Button
            variant="quiet"
            onClick={onRevalidate}
            disabled={validating || item.status.generating}
          >
            Re-validate
          </Button>
        </div>
      </div>
    </li>
  );
}

const REVIEW_CHECKLIST = [
  "The brief reads like a real client, and the task fits in 15 + 30 minutes.",
  "Each hidden fact is something the client would plausibly know but leave out, and its reveal condition needs a specific question.",
  "solution.py applies exactly the rules in the hidden facts, and nothing the consultant couldn't learn.",
  "The data in data/*.csv looks realistic, and its mess matches what the brief warns about.",
  "The output contract matches what the brief asks for, and the answer key's numbers look right.",
];

function ReviewChecklist({ id }: { id: string }) {
  return (
    <details className="mt-4 max-w-[80ch] rounded-md border border-flag/30 bg-flag-soft/60 px-4 py-3 text-[13px]">
      <summary className="cursor-pointer font-medium text-flag">Review before you trust it</summary>
      <p className="mt-2 text-ink-muted">
        This scenario wasn't written or checked by a person yet. Open{" "}
        <code className="font-mono">scenarios/{id}/</code> and check:
      </p>
      <ul className="mt-2 grid gap-1.5">
        {REVIEW_CHECKLIST.map((item) => (
          <li key={item} className="flex gap-2">
            <span aria-hidden="true" className="text-ink-faint">
              ☐
            </span>
            {item}
          </li>
        ))}
      </ul>
      <p className="mt-2 text-ink-muted">
        After hand edits, use Re-validate. Once it passes and you're happy, mark it verified.
      </p>
    </details>
  );
}

export function ScenarioList() {
  const [data, setData] = useState<ListResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState<{ id: string; scenarioId: string } | null>(null);

  useEffect(() => {
    api<{ current: { id: string; scenarioId: string } | null }>("/api/sessions")
      .then((r) => setCurrent(r.current))
      .catch(() => undefined);
  }, []);

  const load = useCallback(async () => {
    try {
      setData(await api<ListResponse>("/api/scenarios"));
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const busy =
    data !== null &&
    (data.validation.running ||
      (data.validation.infraError === null && data.scenarios.some((s) => !s.status.validation)));

  useEffect(() => {
    if (!busy) return;
    const timer = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(timer);
  }, [busy, load]);

  const act = async (path: string, body?: unknown) => {
    try {
      await api(path, { method: "POST", body });
      await load();
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const validating = new Set(data ? [data.validation.current, ...data.validation.pending] : []);

  return (
    <section aria-label="Scenarios" className="mt-10">
      {current && (
        <div className="mb-6 flex items-center justify-between rounded-md border border-ledger/30 bg-ledger-soft px-4 py-3 text-[14px]">
          <p>You have a session in progress.</p>
          <Link
            href={`/sessions/${current.id}`}
            className="font-medium text-ledger underline underline-offset-2"
          >
            Resume it
          </Link>
        </div>
      )}
      {error && (
        <p role="alert" className="mb-4 rounded-md bg-stop-soft px-4 py-3 text-[14px] text-stop">
          {error}
        </p>
      )}
      {data?.validation.infraError && (
        <p role="alert" className="mb-4 rounded-md bg-flag-soft px-4 py-3 text-[14px] text-flag">
          Scenarios can't be validated right now: {data.validation.infraError} Fix it in Settings
          and this page will retry.
        </p>
      )}
      <GenerateScenario onChanged={() => void load()} />
      {!data && !error && <p className="text-[14px] text-ink-faint">Loading scenarios…</p>}
      {data && data.scenarios.length === 0 && (
        <p className="text-[15px] text-ink-muted">
          No scenarios found. Add one under <code className="font-mono">scenarios/</code>.
        </p>
      )}
      {data && data.scenarios.length > 0 && (
        <ul className="divide-y divide-rule border-y border-rule-strong">
          {data.scenarios.map((item) => (
            <ScenarioRow
              key={item.id}
              item={item}
              validating={validating.has(item.id)}
              onRevalidate={() => act(`/api/scenarios/${item.id}/validate`)}
              onVerify={() => act(`/api/scenarios/${item.id}/verify`, { hash: item.status.hash })}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
