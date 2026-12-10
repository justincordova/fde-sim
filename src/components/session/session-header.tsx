"use client";

import { Button } from "@/components/ui/button";
import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Pill } from "@/components/ui/pill";
import type { PublicSession } from "@/lib/sessions/view";
import { CheckpointTimeline } from "./checkpoint-timeline";
import { Countdown } from "./countdown";

export function SessionHeader({
  session,
  serverNow,
  aiInFlight,
  onTransition,
}: {
  session: PublicSession;
  serverNow: () => number;
  /** AI calls from this tab still waiting for a reply. */
  aiInFlight: boolean;
  onTransition: (action: string) => Promise<void>;
}) {
  const s = session;
  const part = s.state === "part2" ? "Part 2" : s.state === "part1" ? "Part 1" : null;
  const deadline =
    s.state === "part1" ? s.part1.deadline : s.state === "part2" ? s.part2.deadline : null;
  const limitMinutes = s.state === "part2" ? s.timers.part2Minutes : s.timers.part1Minutes;
  const canPause =
    s.mode === "practice" && s.timers.enabled && (s.state === "part1" || s.state === "part2");

  return (
    <div className="relative border-b border-rule bg-sheet">
      <div className="mx-auto flex max-w-[1600px] items-center gap-6 px-6 py-3">
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-2 truncate text-[12px] text-ink-faint">
            <Pill
              tone={s.mode === "exam" ? "flag" : "neutral"}
              className="h-[18px] px-1.5 text-[10.5px]"
            >
              {s.mode === "exam" ? "Exam" : "Practice"}
            </Pill>
          </p>
          <h1
            className="truncate text-[17px] font-semibold tracking-[-0.01em]"
            title={s.scenario.title}
          >
            {s.scenario.title}
          </h1>
        </div>
        {s.state === "part1" && !s.pausedAt && (
          <CheckpointTimeline session={s} serverNow={serverNow} />
        )}
        {part && (
          <span className="flex h-10 items-center rounded-lg border border-rule bg-sheet-2/50 px-3">
            <Countdown
              label={part}
              deadline={deadline}
              serverNow={serverNow}
              frozenAt={s.pausedAt}
              limitMs={s.timers.enabled ? limitMinutes * 60_000 : null}
              held={s.ignoreAiWait && aiInFlight}
              rule
            />
          </span>
        )}
        <div className="flex items-center gap-2">
          {canPause && !s.pausedAt && (
            <Button onClick={() => void onTransition("pause")}>Pause</Button>
          )}
          {s.state === "part1" && !s.pausedAt && (
            <ConfirmButton
              label="Submit"
              variant="primary"
              title="Submit Part 1?"
              description="Your plan and note are handed in as they are, and Part 1 becomes read-only. You can't come back to it."
              confirmLabel="Submit Part 1"
              cancelLabel="Keep working"
              onConfirm={() => onTransition("finish-part1")}
            />
          )}
          {s.state === "part2" && !s.pausedAt && (
            <ConfirmButton
              label="Submit"
              variant="primary"
              title="Submit your tool?"
              description="server.py is handed in as it was last saved. The hidden tests run on it, then the session is graded. You can't edit it afterwards."
              confirmLabel="Submit and grade"
              cancelLabel="Keep working"
              onConfirm={() => onTransition("finish")}
            />
          )}
          {(s.state === "part1" || s.state === "between" || s.state === "part2") && (
            <ConfirmButton
              label="Abandon"
              variant="quiet"
              tone="danger"
              title="Abandon this session?"
              description="It stops here and won't be graded. It stays in History as abandoned."
              confirmLabel="Abandon session"
              cancelLabel="Keep going"
              onConfirm={() => onTransition("abandon")}
            />
          )}
        </div>
      </div>
    </div>
  );
}
