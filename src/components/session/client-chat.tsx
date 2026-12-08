"use client";

import { useState } from "react";
import type { PublicSession } from "@/lib/sessions/view";
import { Bubble, Composer, MessageList } from "./chat";

export function ClientChat({
  session,
  send,
}: {
  session: PublicSession;
  send: (message: string) => Promise<void>;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const persona = session.scenario.persona;
  const firstName = persona.name.split(" ")[0];
  const canUse = session.access.client === "use";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <MessageList
        count={session.client.length}
        empty={`Ask ${firstName} what you need to know. They only share details you ask about.`}
      >
        {session.client.map((m) => (
          <Bubble
            key={`${m.at}-${m.role}`}
            from={m.role === "user" ? "user" : m.role === "error" ? "error" : "other"}
            who={
              m.role === "user" ? "You" : m.role === "error" ? "Couldn't get a reply" : persona.name
            }
            late={m.late}
          >
            {m.text}
          </Bubble>
        ))}
        {pending && <p className="text-[13px] text-ink-faint">{firstName} is replying…</p>}
      </MessageList>
      {error && (
        <p role="alert" className="mb-2 text-[13px] text-stop">
          {error}
        </p>
      )}
      {canUse && (
        <Composer
          placeholder={`Message ${firstName}`}
          disabled={!canUse}
          pending={pending}
          onSend={async (text) => {
            setPending(true);
            setError(null);
            try {
              await send(text);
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
