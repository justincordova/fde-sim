"use client";

import { CopyButton } from "@/components/ui/copy-button";
import { Prose } from "@/components/ui/prose";
import type { PublicAssistantAnswer, PublicSession } from "@/lib/sessions/view";
import { cn } from "@/utils/cn";
import { ChatError, Composer, LateTag, MessageList, Replying, usePendingSend } from "./chat";

function Question({ text, sending = false }: { text: string; sending?: boolean }) {
  return (
    <div className="mb-2 flex justify-end">
      <p
        className={cn(
          "max-w-[88%] rounded-md bg-ledger-soft px-3.5 py-2.5 text-[14px] break-words whitespace-pre-wrap",
          sending && "opacity-70"
        )}
      >
        {text}
      </p>
    </div>
  );
}

function Answer({ entry, animate }: { entry: PublicAssistantAnswer; animate: boolean }) {
  return (
    <div className="mb-6">
      <Question text={entry.question} />
      <div className={cn("rounded-md border border-rule bg-sheet", animate && "animate-rise-in")}>
        <div className="flex items-baseline justify-between border-b border-rule px-3.5 py-2 text-[12px] text-ink-faint">
          <span>
            Data assistant
            {entry.late && <LateTag />}
          </span>
          {entry.attempts > 1 && <span>Fixed its own code {entry.attempts - 1}×</span>}
        </div>
        {entry.explanation && (
          <Prose className="px-3.5 pt-3 text-[14px] leading-relaxed" text={entry.explanation} />
        )}
        {entry.result && (
          <div className="px-3.5 pt-3">
            <p className="mb-1 text-[12px] text-ink-faint">
              Result
              {entry.result.rows !== null &&
                ` (${entry.result.rows.toLocaleString()} ${entry.result.rows === 1 ? "row" : "rows"}${entry.result.truncated ? ", first 50 shown" : ""})`}
            </p>
            <pre className="max-h-72 overflow-auto rounded-md bg-paper px-3 py-2 font-mono text-[12.5px] leading-snug">
              {entry.result.text}
            </pre>
          </div>
        )}
        {entry.error && (
          <p
            role="alert"
            className="mx-3.5 mt-3 rounded-md bg-stop-soft px-3 py-2 font-mono text-[12.5px] text-stop"
          >
            {entry.error}
          </p>
        )}
        {entry.code && (
          <details className="disclosure px-3.5 pt-3 pb-3" open>
            <summary className="text-[12px] text-ink-faint transition-colors hover:text-ink">
              Code that produced this
            </summary>
            <div className="relative mt-1">
              <pre className="max-h-72 overflow-auto rounded-md bg-code py-2 pr-20 pl-3 font-mono text-[12.5px] leading-snug text-code-ink">
                {entry.code}
              </pre>
              <CopyButton
                text={entry.code}
                what="Code copied"
                tone="dark"
                className="absolute top-1.5 right-2"
              />
            </div>
          </details>
        )}
      </div>
    </div>
  );
}

export function AssistantChat({
  session,
  ask,
}: {
  session: PublicSession;
  ask: (question: string) => Promise<void>;
}) {
  const { pending, error, onSend } = usePendingSend(ask);
  const canUse = session.access.assistant === "use";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <MessageList
        count={session.assistant.length}
        pending={pending !== null}
        empty="Ask the assistant to count or check something in the data. It shows the code it ran, so you can check how it counted."
      >
        {(isNew) => (
          <>
            {session.assistant.map((entry, i) => (
              <Answer key={entry.askedAt} entry={entry} animate={isNew(i)} />
            ))}
            {pending !== null && (
              <div className="mb-6">
                <Question text={pending} sending />
                <Replying who="Data assistant" text="Writing and running code…" />
              </div>
            )}
          </>
        )}
      </MessageList>
      <ChatError error={error} />
      {canUse && (
        <Composer
          placeholder="Ask the data assistant"
          sendLabel="Ask"
          disabled={!canUse}
          pending={pending !== null}
          onSend={onSend}
        />
      )}
    </div>
  );
}
