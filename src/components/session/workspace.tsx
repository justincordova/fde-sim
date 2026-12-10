"use client";

import { Check, ChevronLeft, Code2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useState } from "react";
import { GradeReport } from "@/components/report/grade-report";
import { Button, buttonClass } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { CopyButton } from "@/components/ui/copy-button";
import { Pill } from "@/components/ui/pill";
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
    <section className="rounded-xl border border-rule bg-sheet shadow-card">
      <div className="flex items-center justify-between border-b border-rule px-4 py-2.5">
        <h2 className="text-[13.5px] font-semibold">{title}</h2>
        {text.trim() && <CopyButton text={text} what={`${title} copied`} />}
      </div>
      <div className="min-h-24 px-4 py-3 text-[14px] leading-relaxed break-words whitespace-pre-wrap">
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
    <Page width="mx-auto max-w-[920px]">
      <section className="flex flex-wrap items-center gap-6 rounded-2xl border border-rule bg-sheet px-7 py-7 shadow-card">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-full border border-ledger/30 bg-ledger-soft text-ledger">
          <Check className="size-6" strokeWidth={2.2} />
        </span>
        <div className="min-w-[260px] flex-1">
          <h2 className="text-[22px] font-semibold tracking-[-0.025em]">Part 1 is done</h2>
          <p className="mt-1 max-w-[56ch] text-[14.5px] leading-relaxed text-ink-muted">
            Next you build the tool in Python with a coach. Your plan comes with you; Part 1 is now
            read-only.
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <ConfirmButton
            variant="primary"
            className="h-10 px-5"
            label={
              <>
                <Code2 className="size-4" strokeWidth={2} />
                Start Part 2
              </>
            }
            title={session.timers.enabled ? "Start Part 2's clock?" : "Start Part 2?"}
            description={
              session.timers.enabled
                ? `The ${session.timers.part2Minutes}-minute timer starts now. You'll build the tool in server.py with the coach, and the hidden tests run when you submit or time runs out.`
                : "You'll build the tool in server.py with the coach. The hidden tests run when you submit."
            }
            confirmLabel={session.timers.enabled ? "Start the timer" : "Start Part 2"}
            cancelLabel="Not yet"
            onConfirm={onStart}
          />
          {session.part2AutoStartAt && (
            <Countdown
              label="Starts by itself in"
              deadline={session.part2AutoStartAt}
              serverNow={serverNow}
            />
          )}
        </div>
      </section>
      <div className="mt-5 grid gap-5 md:grid-cols-2">
        <ReadOnlyText title="Your plan" text={session.deliverables.plan.text} />
        <ReadOnlyText title="Your note to the client" text={session.deliverables.note.text} />
      </div>
    </Page>
  );
}

function Paused({ onResume }: { onResume: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <main className="mx-auto mt-24 flex max-w-[520px] animate-rise-in flex-col items-center rounded-2xl border border-rule bg-sheet px-10 py-10 text-center shadow-card">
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
    <main className="mx-auto max-w-[1120px] animate-rise-in px-8 pt-8 pb-24">
      <Link
        href="/history"
        className="inline-flex items-center gap-1 text-[13px] text-ink-faint transition-colors hover:text-ink"
      >
        <ChevronLeft className="size-3.5" />
        History
      </Link>
      <div className="mt-3 mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
        <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.03em] text-pretty">
          {session.scenario.title}
        </h1>
        <div className="flex flex-wrap gap-1.5">
          <Pill>{session.scenario.track === "practice" ? "Practice" : "Assessment"}</Pill>
          <Pill>
            {session.runs.length} sample test run{session.runs.length === 1 ? "" : "s"}
          </Pill>
          {session.hiddenTests && (
            <Pill>
              {session.hiddenTests.passed} of {session.hiddenTests.total} hidden tests
            </Pill>
          )}
          {abandoned && (
            <Pill tone="flag" className="cursor-help">
              <span title="Abandoned sessions are still graded, but left out of progress comparisons">
                Abandoned
              </span>
            </Pill>
          )}
        </div>
      </div>
      <GradeReport sessionId={session.id} />
      <details className="disclosure mt-5 rounded-xl border border-rule bg-sheet px-5 py-4 shadow-card">
        <summary className="text-[15px] font-semibold tracking-[-0.015em]">Your work</summary>
        <div className="mt-6 grid gap-6">
          <ReadOnlyText title="Plan" text={session.deliverables.plan.text} />
          <ReadOnlyText title="Note to the client" text={session.deliverables.note.text} />
          <section>
            <div className="mb-2 flex items-baseline justify-between">
              <h2 className="text-[15px] font-semibold">server.py (at hand-in)</h2>
              <CopyButton text={session.deliverables.serverPy.text} what="server.py copied" />
            </div>
            <pre className="max-h-[640px] overflow-auto rounded-md bg-code px-4 py-3 font-mono text-[12.5px] leading-snug text-code-ink">
              {session.deliverables.serverPy.text || "(empty)"}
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
        <div className="mt-6 flex gap-2">
          <Button onClick={() => void refresh()}>Try again</Button>
          <Link href="/" className={buttonClass("quiet")}>
            Back to Home
          </Link>
        </div>
      </main>
    );
  }

  const over = session.state === "finished" || session.state === "abandoned";

  /**
   * Runs a transition. A failure is toasted, unless it came from a ConfirmDialog (`confirmed`):
   * then it's re-thrown so the dialog stays open and shows the error inline.
   */
  const act = async (action: string, { confirmed = false }: { confirmed?: boolean } = {}) => {
    try {
      // Handing work in needs the latest edits on the server; abandoning doesn't.
      await mutate(
        `/api/sessions/${id}/transition`,
        { action },
        {
          requireSaved:
            action === "finish" || action === "finish-part1" || action === "start-part2",
        }
      );
    } catch (err) {
      await refresh();
      if (confirmed) throw err;
      toast.error("That didn't go through", { description: (err as Error).message });
    }
  };

  const running = !session.pausedAt && (session.state === "part1" || session.state === "part2");
  // A running part is the page's main landmark; the other states render their own <main>.
  const Shell = running ? "main" : "div";

  return (
    // A running part fills the window exactly: the header takes its height, the part the rest.
    <Shell
      data-wide-page={over ? undefined : ""}
      className={running ? "flex h-dvh flex-col overflow-hidden" : undefined}
    >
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
          onTransition={(action) => act(action, { confirmed: true })}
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
          // A failed mark only leaves the unread dot on; the next look at the chat retries.
          markClientRead={() =>
            mutate(`/api/sessions/${id}/client/read`, {}).then(
              () => undefined,
              () => undefined
            )
          }
        />
      ) : session.state === "between" ? (
        <BetweenParts
          session={session}
          serverNow={serverNow}
          onStart={() => act("start-part2", { confirmed: true })}
        />
      ) : session.state === "part2" ? (
        <Part2View
          session={session}
          tabId={tabId}
          serverNow={serverNow}
          onConflict={onConflict}
          sendCoach={(message, serverPy) =>
            tracked(() => mutate(`/api/sessions/${id}/coach`, { message, serverPy }))
          }
        />
      ) : (
        <Finished session={session} />
      )}
    </Shell>
  );
}
