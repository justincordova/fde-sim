"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicSession } from "@/lib/sessions/view";
import { type ApiClientError, api } from "@/utils/api-client";

const POLL_MS = 10_000;

function tabIdFor(): string {
  const key = "fde-sim:tab-id";
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID().slice(0, 12);
    sessionStorage.setItem(key, id);
  }
  return id;
}

/** Loads a session, keeps it fresh, and tracks the offset between this browser's clock and the server's. */
export function useSession(id: string) {
  const [session, setSession] = useState<PublicSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const offsetRef = useRef(0);
  const [tabId, setTabId] = useState("");

  useEffect(() => setTabId(tabIdFor()), []);

  const accept = useCallback((next: PublicSession, sentAt: number) => {
    const receivedAt = Date.now();
    offsetRef.current = Date.parse(next.serverNow) - (sentAt + receivedAt) / 2;
    setSession(next);
  }, []);

  const refresh = useCallback(async () => {
    const sentAt = Date.now();
    try {
      accept(await api<PublicSession>(`/api/sessions/${id}`), sentAt);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id, accept]);

  /** Runs a mutating call that returns the updated session. */
  const mutate = useCallback(
    async (path: string, body: unknown) => {
      const sentAt = Date.now();
      const next = await api<PublicSession>(path, { method: "POST", body });
      accept(next, sentAt);
      return next;
    },
    [accept]
  );

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);

  // Refresh right after the next deadline or auto-start, so the screen changes on time.
  useEffect(() => {
    if (!session || session.pausedAt) return;
    const next = [session.part1.deadline, session.part2AutoStartAt, session.part2.deadline]
      .filter((t): t is string => t !== null)
      .map((t) => Date.parse(t) - offsetRef.current - Date.now())
      .filter((delta) => delta > 0)
      .sort((a, b) => a - b)[0];
    if (next === undefined || next > 60 * 60_000) return;
    const timer = setTimeout(() => void refresh(), next + 400);
    return () => clearTimeout(timer);
  }, [session, refresh]);

  /** Server time now, from this browser's clock plus the measured offset. */
  const serverNow = useCallback(() => Date.now() + offsetRef.current, []);

  return { session, error, refresh, mutate, serverNow, tabId, conflict, setConflict };
}

export type SaveState = "saved" | "saving" | "unsaved" | "locked" | "error";

interface SaverOptions {
  sessionId: string;
  name: "plan" | "note" | "summary" | "mainPy";
  serverText: string;
  serverRevision: number;
  editable: boolean;
  tabId: string;
  serverNow: () => number;
  deadline: string | null;
  onConflict: () => void;
}

const DEBOUNCE_MS = 800;
const FLUSH_BEFORE_DEADLINE_MS = 5_000;

/**
 * Local editing state for one deliverable: debounced saves, one in flight at a time,
 * a localStorage backup of unsaved edits, and an immediate save 5 s before the deadline.
 */
export function useDeliverable(options: SaverOptions) {
  const { sessionId, name, editable, tabId, serverNow, onConflict } = options;
  const storageKey = `fde-sim:${sessionId}:${name}`;
  const [text, setText] = useState(options.serverText);
  const [state, setState] = useState<SaveState>("saved");
  const [message, setMessage] = useState<string | null>(null);
  const revisionRef = useRef(options.serverRevision);
  const textRef = useRef(options.serverText);
  const editedAtRef = useRef(0);
  const inFlight = useRef(false);
  const again = useRef(false);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Take newer text from the server when there are no local edits (another device, or first load).
  useEffect(() => {
    if (!dirty.current && options.serverRevision >= revisionRef.current) {
      revisionRef.current = options.serverRevision;
      textRef.current = options.serverText;
      setText(options.serverText);
    }
  }, [options.serverText, options.serverRevision]);

  const save = useCallback(async () => {
    if (!dirty.current || !tabId) return;
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    dirty.current = false;
    const sending = textRef.current;
    setState("saving");
    try {
      const result = await api<{ revision: number }>(
        `/api/sessions/${sessionId}/deliverables/${name}`,
        {
          method: "PUT",
          body: {
            text: sending,
            baseRevision: revisionRef.current,
            tabId,
            createdAt: editedAtRef.current || serverNow(),
          },
        }
      );
      revisionRef.current = result.revision;
      if (textRef.current === sending) localStorage.removeItem(storageKey);
      setState(dirty.current ? "unsaved" : "saved");
      setMessage(null);
    } catch (err) {
      dirty.current = true;
      const error = err as ApiClientError;
      if (error.code === "conflict") {
        onConflict();
        setState("error");
      } else if (error.code === "time" || error.code === "locked") {
        dirty.current = false;
        setState("locked");
      } else {
        setState("error");
      }
      setMessage(error.message);
    } finally {
      inFlight.current = false;
      if (again.current) {
        again.current = false;
        void save();
      }
    }
  }, [sessionId, name, tabId, serverNow, storageKey, onConflict]);

  const change = useCallback(
    (next: string) => {
      if (!editable) return;
      textRef.current = next;
      editedAtRef.current = serverNow();
      dirty.current = true;
      setText(next);
      setState("unsaved");
      localStorage.setItem(storageKey, JSON.stringify({ text: next, at: Date.now() }));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), DEBOUNCE_MS);
    },
    [editable, serverNow, storageKey, save]
  );

  // Restore edits that never reached the server (for example after the server restarted).
  // Runs once per deliverable, so it deliberately ignores later changes to the server text.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore only on mount
  useEffect(() => {
    if (!editable) return;
    const raw = localStorage.getItem(storageKey);
    if (!raw) return;
    try {
      const backup = JSON.parse(raw) as { text: string };
      if (backup.text !== options.serverText) {
        change(backup.text);
        setMessage("Restored edits that hadn't been saved yet.");
      } else {
        localStorage.removeItem(storageKey);
      }
    } catch {
      localStorage.removeItem(storageKey);
    }
  }, [editable, storageKey]);

  // Save immediately shortly before the deadline instead of waiting for the debounce.
  useEffect(() => {
    if (!options.deadline || !editable) return;
    const delta = Date.parse(options.deadline) - FLUSH_BEFORE_DEADLINE_MS - serverNow();
    if (delta < 0) return;
    const t = setTimeout(() => void save(), delta);
    return () => clearTimeout(t);
  }, [options.deadline, editable, serverNow, save]);

  return { text, change, state, message, flush: save };
}
