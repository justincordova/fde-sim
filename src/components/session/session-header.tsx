"use client";

import { ConfirmButton } from "@/components/ui/confirm-dialog";
import { Pill } from "@/components/ui/pill";
import { checkNote, checkPlan, PLAN_WORDS } from "@/lib/sessions/deliverable-checks";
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
  const live = s.state === "part1" || s.state === "between" || s.state === "part2";

  return (
    <div className="relative border-b border-rule bg-sheet">
      <div className="mx-auto flex max-w-[1600px] items-center gap-6 px-6 py-3">
        <div className="min-w-0 flex-1">
          {!live && (
            <p className="flex items-center gap-2 truncate text-[12px] text-ink-faint">
              <Pill
                tone={s.scenario.track === "practice" ? "ledger" : "flag"}
                className="h-[18px] px-1.5 text-[10.5px]"
              >
                {s.scenario.track === "practice" ? "Practice" : "Assessment"}
              </Pill>
            </p>
          )}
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
          <span className="flex h-10 items-center">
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
          {s.state === "part1" && !s.pausedAt && (
            <ConfirmButton
              label="Submit"
              variant="primary"
              title="Submit Part 1?"
              description="Your plan and note are handed in as they are, and Part 1 becomes read-only. You can't come back to it."
              confirmLabel="Submit Part 1"
              cancelLabel="Keep working"
              onConfirm={() => onTransition("finish-part1")}
            >
              <HandInWarnings warnings={part1Warnings(s)} />
            </ConfirmButton>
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
            >
              <HandInWarnings warnings={part2Warnings(s)} />
            </ConfirmButton>
          )}
          {live && (
            <ConfirmButton
              label="Abandon"
              variant="quiet"
              tone="danger"
              title="Abandon this session?"
              description="It stops here and is graded as it stands, marked abandoned in History."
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

/** What's worth a second look before Part 1 is handed in (as last saved). */
function part1Warnings(s: PublicSession): string[] {
  const plan = checkPlan(s.deliverables.plan.text);
  const note = checkNote(s.deliverables.note.text);
  const warnings: string[] = [];
  if (plan.words < PLAN_WORDS.min)
    warnings.push(
      `The plan has ${plan.words} words; the target is ${PLAN_WORDS.min}–${PLAN_WORDS.max}.`
    );
  if (note.words === 0) warnings.push("The note to the client is empty.");
  else if (!note.withinLimit)
    warnings.push(`The note is ${note.words} words; the limit is ${note.max}.`);
  return warnings;
}

/** What's worth a second look before the tool is handed in. */
function part2Warnings(s: PublicSession): string[] {
  const last = s.runs.at(-1);
  if (!last) return ["You haven't run the sample tests yet."];
  if (last.passed < last.total)
    return [`Your last sample run passed ${last.passed} of ${last.total}.`];
  return [];
}

function HandInWarnings({ warnings }: { warnings: string[] }) {
  if (warnings.length === 0) return null;
  return (
    <ul className="grid gap-1 rounded-md bg-flag-soft px-3 py-2 text-flag">
      {warnings.map((w) => (
        <li key={w}>{w}</li>
      ))}
    </ul>
  );
}
