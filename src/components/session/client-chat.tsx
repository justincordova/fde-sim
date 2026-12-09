"use client";

import type { PublicSession } from "@/lib/sessions/view";
import { Bubble, ChatError, Composer, MessageList, Replying, usePendingSend } from "./chat";

export function ClientChat({
  session,
  send,
}: {
  session: PublicSession;
  send: (message: string) => Promise<void>;
}) {
  const { pending, error, onSend } = usePendingSend(send);
  const persona = session.scenario.persona;
  const firstName = persona.name.split(" ")[0];
  const canUse = session.access.client === "use";

  return (
    <div className="flex h-full min-h-0 flex-col">
      <MessageList
        count={session.client.length}
        pending={pending !== null}
        empty={`Ask ${firstName} what you need to know. They only share details you ask about.`}
      >
        {(isNew) => (
          <>
            {session.client.map((m, i) => (
              <Bubble
                key={`${m.at}-${m.role}`}
                from={m.role === "user" ? "user" : m.role === "error" ? "error" : "other"}
                who={
                  m.role === "user"
                    ? "You"
                    : m.role === "error"
                      ? "Couldn't get a reply"
                      : persona.name
                }
                late={m.late}
                avatar={m.role === "client" ? persona.name : undefined}
                // Your own messages were already shown while sending; only replies arrive.
                animate={m.role !== "user" && isNew(i)}
              >
                {m.text}
              </Bubble>
            ))}
            {pending !== null && (
              <>
                <Bubble from="user" who="You" sending>
                  {pending}
                </Bubble>
                <Replying
                  who={persona.name}
                  avatar={persona.name}
                  text={`${firstName} is replying…`}
                />
              </>
            )}
          </>
        )}
      </MessageList>
      <ChatError error={error} />
      {canUse && (
        <Composer
          placeholder={`Message ${firstName}`}
          disabled={!canUse}
          pending={pending !== null}
          onSend={onSend}
        />
      )}
    </div>
  );
}
