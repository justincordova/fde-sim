"use client";

import Link from "next/link";
import { GradeReport } from "@/components/report/grade-report";
import { Button } from "@/components/ui/button";
import type { PublicSession } from "@/lib/sessions/view";
import { Countdown } from "./countdown";
import { Part1View } from "./part1-view";
import { Part2View } from "./part2-view";
import { SessionHeader } from "./session-header";
import { useSession } from "./use-session";

function ReadOnlyText({ title, text }: { title: string; text: string }) {
  return (
    <section>
      <h2 className="mb-2 text-[15px] font-semibold">{title}</h2>
      <div className="min-h-24 rounded-md border border-rule bg-sheet px-4 py-3 text-[14px] leading-relaxed whitespace-pre-wrap">
        {text.trim() ? text : <span className="text-ink-faint">Empty</span>}
      </div>
    </section>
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
    <main className="mx-auto max-w-[900px] px-8 pt-12 pb-24">
      <h2 className="text-[24px] font-semibold tracking-tight">Part 1 is done</h2>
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
    </main>
  );
}

function Paused({ onResume }: { onResume: () => Promise<void> }) {
  return (
    <main className="mx-auto max-w-[900px] px-8 pt-24 text-center">
      <h2 className="text-[24px] font-semibold tracking-tight">Paused</h2>
      <p className="mt-2 text-[15px] text-ink-muted">
        The clock is stopped and your work is hidden. Resuming moves the deadline later by the time
        you were away.
      </p>
      <Button className="mt-6" variant="primary" onClick={() => void onResume()}>
        Resume
      </Button>
    </main>
  );
}

function Finished({ session }: { session: PublicSession }) {
  const abandoned = session.state === "abandoned";
  return (
    <main className="mx-auto max-w-[1000px] px-8 pt-12 pb-24">
      <p className="text-[13px] text-ink-faint">
        <Link href="/history" className="hover:text-ink">
          History
        </Link>
      </p>
      <h2 className="mt-1 text-[24px] font-semibold tracking-tight">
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
      <details className="mt-12 border-t border-rule pt-6">
        <summary className="cursor-pointer text-[17px] font-semibold tracking-tight">
          Your work
        </summary>
        <div className="mt-6 grid gap-6">
          <ReadOnlyText title="Plan" text={session.deliverables.plan.text} />
          <ReadOnlyText title="Note to the client" text={session.deliverables.note.text} />
          <ReadOnlyText title="Summary" text={session.deliverables.summary.text} />
          <section>
            <h2 className="mb-2 text-[15px] font-semibold">main.py (final editor contents)</h2>
            <pre className="overflow-auto rounded-md bg-ink px-4 py-3 font-mono text-[12.5px] leading-snug text-paper">
              {session.deliverables.mainPy.text}
            </pre>
          </section>
        </div>
      </details>
    </main>
  );
}

export function SessionWorkspace({ id }: { id: string }) {
  const { session, error, refresh, mutate, serverNow, tabId, conflict, setConflict } =
    useSession(id);
  const onConflict = () => setConflict(true);

  if (!session) {
    return (
      <main className="mx-auto max-w-[1180px] px-8 pt-24">
        {error ? (
          <p role="alert" className="text-[15px] text-stop">
            {error}
          </p>
        ) : (
          <p className="text-[14px] text-ink-faint">Loading session…</p>
        )}
      </main>
    );
  }

  const over = session.state === "finished" || session.state === "abandoned";

  const act = async (action: string) => {
    try {
      await mutate(`/api/sessions/${id}/transition`, { action });
    } catch {
      await refresh();
    }
  };

  return (
    <div>
      {conflict && (
        <div role="alert" className="border-b border-flag/30 bg-flag-soft">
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
          onStep={async (step) => {
            await mutate(`/api/sessions/${id}/step`, { step }).catch(() => refresh());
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
          sendClient={async (message) => {
            await mutate(`/api/sessions/${id}/client`, { message });
          }}
          askAssistant={async (question) => {
            await mutate(`/api/sessions/${id}/assistant`, { question });
          }}
        />
      ) : session.state === "between" ? (
        <BetweenParts session={session} serverNow={serverNow} onStart={() => act("start-part2")} />
      ) : session.state === "part2" ? (
        <Part2View
          session={session}
          tabId={tabId}
          serverNow={serverNow}
          onConflict={onConflict}
          sendCoach={async (message, mainPy) => {
            await mutate(`/api/sessions/${id}/coach`, { message, mainPy });
          }}
        />
      ) : (
        <Finished session={session} />
      )}
    </div>
  );
}
