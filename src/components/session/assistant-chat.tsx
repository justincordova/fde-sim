"use client";

import { useState } from "react";
import type { PublicAssistantAnswer, PublicSession } from "@/lib/sessions/view";
import { Composer, LateTag, MessageList } from "./chat";

function Answer({ entry }: { entry: PublicAssistantAnswer }) {
  return (
    <div className="mb-6">
      <div className="mb-2 flex justify-end">
        <p className="max-w-[88%] rounded-lg bg-ledger-soft px-3.5 py-2.5 text-[14px] whitespace-pre-wrap">
          {entry.question}
        </p>
      </div>
      <div className="rounded-lg border border-rule bg-sheet">
        <div className="flex items-baseline justify-between border-b border-rule px-3.5 py-2 text-[12px] text-ink-faint">
          <span>
            Data assistant
            {entry.late && <LateTag />}
          </span>
          {entry.attempts > 1 && <span>Fixed its own code {entry.attempts - 1}×</span>}
        </div>
        {entry.explanation && (
          <p className="px-3.5 pt-3 text-[14px] leading-relaxed">{entry.explanation}</p>
        )}
        {entry.result && (
          <div className="px-3.5 pt-3">
            <p className="mb-1 text-[12px] text-ink-faint">
              Result
              {entry.result.rows !== null &&
                ` (${entry.result.rows.toLocaleString()} rows${entry.result.truncated ? ", first 50 shown" : ""})`}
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
          <details className="px-3.5 pt-3 pb-3" open>
            <summary className="cursor-pointer text-[12px] text-ink-faint">
              Code that produced this
            </summary>
            <pre className="mt-1 max-h-72 overflow-auto rounded-md bg-ink px-3 py-2 font-mono text-[12.5px] leading-snug text-paper">
              {entry.code}
            </pre>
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
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canUse = session.access.assistant === "use";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <MessageList
        count={session.assistant.length}
        empty="Ask the assistant to count or check something in the data. It shows the code it ran, so you can check how it counted."
      >
        {session.assistant.map((entry) => (
          <Answer key={entry.askedAt} entry={entry} />
        ))}
        {pending && <p className="text-[13px] text-ink-faint">Writing and running code…</p>}
      </MessageList>
      {error && (
        <p role="alert" className="mb-2 text-[13px] text-stop">
          {error}
        </p>
      )}
      {canUse && (
        <Composer
          placeholder="Ask the data assistant"
          sendLabel="Ask"
          disabled={!canUse}
          pending={pending}
          onSend={async (text) => {
            setPending(true);
            setError(null);
            try {
              await ask(text);
              return true;
            } catch (err) {
              setError((err as Error).message);
              return false;
            } finally {
              setPending(false);
            }
          }}
        />
      )}
    </div>
  );
}
