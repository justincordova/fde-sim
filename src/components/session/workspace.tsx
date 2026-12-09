"use client";

import Link from "next/link";
import { useCallback, useState } from "react";
import { GradeReport } from "@/components/report/grade-report";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Skeleton, SkeletonText } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import type { PublicSession } from "@/lib/sessions/view";
import { Countdown } from "./countdown";
import { Part1View } from "./part1-view";
import { Part2View } from "./part2-view";
import { SessionHeader } from "./session-header";
import { useSession } from "./use-session";

function ReadOnlyText({ title, text }: { title: string; text: string }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between">
        <h2 className="text-[15px] font-semibold">{title}</h2>
        {text.trim() && <CopyButton text={text} what={`${title} copied`} />}
      </div>
      <div className="min-h-24 rounded-md border border-rule bg-sheet px-4 py-3 text-[14px] leading-relaxed break-words whitespace-pre-wrap">
        {text.trim() ? (
          text
        ) : (
          <span className="text-ink-faint">You didn't write anything here.</span>
        )}
      </div>
    </section>
  );
}

/** Wide like the workspace, so its left edge lines up with the header; the content stays narrow. */
function Page({ children, width }: { children: React.ReactNode; width: string }) {
  return (
    <main className="mx-auto max-w-[1600px] animate-rise-in px-6 pt-12 pb-24">
      <div className={width}>{children}</div>
    </main>
  );
}

function BetweenParts({
  session,
  serverNow,
  onStart,
}: {
  session: PublicSession;
  serverNow: () => number;
  onStart: () => Promise<void>;
}) {
  return (
    <Page width="max-w-[900px]">
      <h2 className="text-[24px] font-semibold tracking-[-0.015em]">Part 1 is done</h2>
      <p className="mt-2 max-w-[62ch] text-[15px] leading-relaxed text-ink-muted">
        Your plan carries into Part 2, where you'll build the tool in Python with a coach. Part 1 is
        now read-only.
      </p>
      <div className="mt-6 flex items-center gap-6">
        <Button variant="primary" onClick={() => void onStart()}>
          Start Part 2
        </Button>
        {session.part2AutoStartAt && (
          <Countdown
            label="Starts by itself in"
            deadline={session.part2AutoStartAt}
            serverNow={serverNow}
          />
        )}
      </div>
      <div className="mt-10 grid gap-6">
        <ReadOnlyText title="Your plan" text={session.deliverables.plan.text} />
        <ReadOnlyText title="Your note to the client" text={session.deliverables.note.text} />
      </div>
    </Page>
  );
}

function Paused({ onResume }: { onResume: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <main className="mx-auto flex max-w-[900px] animate-fade-in flex-col items-center px-8 pt-28 text-center">
      <span aria-hidden="true" className="flex gap-1.5">
        <span className="h-5 w-1.5 rounded-full bg-ink-faint" />
        <span className="h-5 w-1.5 rounded-full bg-ink-faint" />
      </span>
      <h2 className="mt-5 text-[24px] font-semibold tracking-[-0.015em]">Paused</h2>
      <p className="mt-2 max-w-[52ch] text-[15px] leading-relaxed text-ink-muted">
        The clock is stopped and your work is hidden. Resuming moves the deadline later by the time
        you were away.
      </p>
      <Button
        className="mt-6"
        variant="primary"
        busy={busy}
        autoFocus
        onClick={async () => {
          setBusy(true);
          await onResume();
          setBusy(false);
        }}
      >
        Resume
      </Button>
    </main>
  );
}

function Finished({ session }: { session: PublicSession }) {
  const abandoned = session.state === "abandoned";
  return (
    <main className="mx-auto max-w-[1180px] animate-rise-in px-8 pt-12 pb-24">
      <p className="text-[13px] text-ink-faint">
        <Link href="/history" className="transition-colors hover:text-ink">
          History
        </Link>
      </p>
      <h2 className="mt-1 text-[24px] font-semibold tracking-[-0.015em] text-pretty">
        {session.scenario.title}
        {abandoned && (
          <span className="ml-3 align-middle text-[13px] font-medium text-flag">Abandoned</span>
        )}
      </h2>
      <p className="mt-1 mb-8 text-[14px] text-ink-muted">
        {session.mode === "exam" ? "Exam" : "Practice"} mode · {session.runs.length} run
        {session.runs.length === 1 ? "" : "s"}
        {abandoned &&
          " · abandoned sessions are still graded, but left out of progress comparisons"}
      </p>
      <GradeReport sessionId={session.id} />
      <details className="disclosure mt-12 border-t border-rule pt-6">
        <summary className="text-[17px] font-semibold tracking-[-0.01em]">Your work</summary>
        <div className="mt-6 grid gap-6">
          <ReadOnlyText title="Plan" text={session.deliverables.plan.text} />
          <ReadOnlyText title="Note to the client" text={session.deliverables.note.text} />
          <ReadOnlyText title="Summary" text={session.deliverables.summary.text} />
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-[15px] font-semibold">main.py (final editor contents)</h2>
              <CopyButton text={session.deliverables.mainPy.text} what="main.py copied" />
            </div>
            <pre className="max-h-[640px] overflow-auto rounded-md bg-ink px-4 py-3 font-mono text-[12.5px] leading-snug text-paper">
              {session.deliverables.mainPy.text || "(empty)"}
            </pre>
          </section>
        </div>
      </details>
    </main>
  );
}

function WorkspaceSkeleton() {
  return (
    <div aria-busy="true" data-wide-page="">
      <span className="sr-only" role="status">
        Loading session
      </span>
      <div className="border-b border-rule bg-sheet">
        <div className="mx-auto flex max-w-[1600px] items-center gap-6 px-6 py-3">
          <div className="flex-1">
            <Skeleton className="h-3 w-36" />
            <Skeleton className="mt-2 h-5 w-72" />
          </div>
          <Skeleton className="h-7 w-80" />
          <Skeleton className="h-7 w-24" />
          <Skeleton className="h-8 w-56" />
        </div>
      </div>
      <div className="mx-auto grid max-w-[1600px] grid-cols-[minmax(0,44fr)_minmax(0,56fr)] gap-6 px-6 pt-5">
        <div>
          <Skeleton className="h-9 w-full" />
          <Skeleton className="mt-4 h-[420px] w-full" />
        </div>
        <div>
          <Skeleton className="h-[68px] w-full" />
          <Skeleton className="mt-4 h-9 w-full" />
          <SkeletonText lines={3} className="mt-6" />
        </div>
      </div>
    </div>
  );
}

export function SessionWorkspace({ id }: { id: string }) {
  const { session, error, refresh, mutate, serverNow, tabId, conflict, setConflict } =
    useSession(id);
  const onConflict = () => setConflict(true);
  const [inFlight, setInFlight] = useState(0);

  /** Counts AI calls waiting for a reply, so the clock can say when it's held for one. */
  const tracked = useCallback(async (call: () => Promise<unknown>) => {
    setInFlight((n) => n + 1);
    try {
      await call();
    } finally {
      setInFlight((n) => n - 1);
    }
  }, []);

  if (!session) {
    if (!error) return <WorkspaceSkeleton />;
    return (
      <main className="mx-auto max-w-[1180px] px-8 pt-24">
        <h1 className="text-[24px] font-semibold tracking-[-0.015em]">Can't open this session</h1>
        <p role="alert" className="mt-2 text-[15px] text-ink-muted">
          {error}
        </p>
        <Button className="mt-6" onClick={() => void refresh()}>
          Try again
        </Button>
      </main>
    );
  }

  const over = session.state === "finished" || session.state === "abandoned";

  const act = async (action: string) => {
    try {
      await mutate(`/api/sessions/${id}/transition`, { action });
    } catch (err) {
      toast.error("That didn't go through", { description: (err as Error).message });
      await refresh();
    }
  };

  return (
    <div data-wide-page={over ? undefined : ""}>
      {conflict && (
        <div role="alert" className="animate-fade-in border-b border-flag/30 bg-flag-soft">
          <div className="mx-auto flex max-w-[1600px] items-center justify-between px-6 py-2 text-[14px]">
            <p>
              This session changed in another tab. Reload to continue; your unsaved edits are kept
              in this browser.
            </p>
            <Button onClick={() => window.location.reload()}>Reload</Button>
          </div>
        </div>
      )}
      {!over && (
        <SessionHeader
          session={session}
          serverNow={serverNow}
          aiInFlight={inFlight > 0}
          onStep={async (step) => {
            try {
              await mutate(`/api/sessions/${id}/step`, { step });
            } catch (err) {
              toast.error("Couldn't change step", { description: (err as Error).message });
              await refresh();
            }
          }}
          onTransition={act}
        />
      )}
      {session.pausedAt ? (
        <Paused onResume={() => act("resume")} />
      ) : session.state === "part1" ? (
        <Part1View
          session={session}
          tabId={tabId}
          serverNow={serverNow}
          onConflict={onConflict}
          sendClient={(message) => tracked(() => mutate(`/api/sessions/${id}/client`, { message }))}
          askAssistant={(question) =>
            tracked(() => mutate(`/api/sessions/${id}/assistant`, { question }))
          }
        />
      ) : session.state === "between" ? (
        <BetweenParts session={session} serverNow={serverNow} onStart={() => act("start-part2")} />
      ) : session.state === "part2" ? (
        <Part2View
          session={session}
          tabId={tabId}
          serverNow={serverNow}
          onConflict={onConflict}
          sendCoach={(message, mainPy) =>
            tracked(() => mutate(`/api/sessions/${id}/coach`, { message, mainPy }))
          }
        />
      ) : (
        <Finished session={session} />
      )}
    </div>
  );
}
