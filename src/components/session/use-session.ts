"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicSession } from "@/lib/sessions/view";
import { type ApiClientError, api } from "@/utils/api-client";

const POLL_MS = 10_000;
/** Only quick round trips measure the clock offset well: half of a 40 s AI call is a 20 s error. */
const MAX_OFFSET_RTT_MS = 1_000;

/** Loads a session, keeps it fresh, and tracks the offset between this browser's clock and the server's. */
export function useSession(id: string) {
  const [session, setSession] = useState<PublicSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const offsetRef = useRef(0);
  const offsetMeasured = useRef(false);
  const requestSeq = useRef(0);
  const appliedSeq = useRef(0);
  // Per page load, never from sessionStorage: duplicated tabs copy sessionStorage, and two tabs
  // sharing an id would defeat conflict detection.
  const [tabId, setTabId] = useState("");

  useEffect(() => setTabId(crypto.randomUUID().slice(0, 12)), []);

  /** Applies a response unless a newer request's response was already applied. */
  const accept = useCallback((next: PublicSession, seq: number, sentAt: number) => {
    if (seq < appliedSeq.current) return;
    appliedSeq.current = seq;
    const receivedAt = Date.now();
    const rtt = receivedAt - sentAt;
    if (rtt <= MAX_OFFSET_RTT_MS || !offsetMeasured.current) {
      offsetRef.current = Date.parse(next.serverNow) - (sentAt + receivedAt) / 2;
      offsetMeasured.current = true;
    }
    setSession(next);
  }, []);

  const refresh = useCallback(async () => {
    const seq = ++requestSeq.current;
    const sentAt = Date.now();
    try {
      accept(await api<PublicSession>(`/api/sessions/${id}`), seq, sentAt);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    }
  }, [id, accept]);

  /** Runs a mutating call that returns the updated session. Pending edits are saved first. */
  const mutate = useCallback(
    async (path: string, body: unknown) => {
      await flushDeliverables(id);
      const seq = ++requestSeq.current;
      const sentAt = Date.now();
      const next = await api<PublicSession>(path, { method: "POST", body });
      accept(next, seq, sentAt);
      return next;
    },
    [id, accept]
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
 * What this tab last saved for each deliverable. Editors unmount when their tab is hidden, and
 * the session they remount with may predate the save, so they start from whichever is newer.
 */
const lastSaved = new Map<string, { text: string; revision: number }>();

/**
 * The newest text this browser has for a deliverable: unsaved edits, then this tab's last save,
 * then the server's copy.
 */
export function latestDeliverableText(
  sessionId: string,
  name: SaverOptions["name"],
  server: { text: string; revision: number }
): string {
  const storageKey = `fde-sim:${sessionId}:${name}`;
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) return (JSON.parse(raw) as { text: string }).text;
  } catch {
    // An unreadable backup is ignored here; the editor discards it when it mounts.
  }
  const cached = lastSaved.get(storageKey);
  return cached && cached.revision > server.revision ? cached.text : server.text;
}

/** Every mounted deliverable's flush, so a transition can save first. */
const flushers = new Map<string, Set<() => Promise<void>>>();

export async function flushDeliverables(sessionId: string): Promise<void> {
  await Promise.all([...(flushers.get(sessionId) ?? [])].map((flush) => flush()));
}

/**
 * Local editing state for one deliverable: debounced saves sent one at a time, a localStorage
 * backup of unsaved edits, and an immediate save 5 s before the deadline.
 */
export function useDeliverable(options: SaverOptions) {
  const { sessionId, name, editable, tabId, serverNow, onConflict } = options;
  const storageKey = `fde-sim:${sessionId}:${name}`;
  const initial = (() => {
    const cached = lastSaved.get(storageKey);
    return cached && cached.revision > options.serverRevision
      ? cached
      : { text: options.serverText, revision: options.serverRevision };
  })();
  const [text, setText] = useState(initial.text);
  const [state, setState] = useState<SaveState>("saved");
  const [message, setMessage] = useState<string | null>(null);
  const revisionRef = useRef(initial.revision);
  const textRef = useRef(initial.text);
  const editedAtRef = useRef(0);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const deadlineRef = useRef(options.deadline);
  useEffect(() => {
    deadlineRef.current = options.deadline;
  }, [options.deadline]);

  // Take newer text from the server when there are no local edits (another device, or first load).
  useEffect(() => {
    if (!dirty.current && options.serverRevision > revisionRef.current) {
      revisionRef.current = options.serverRevision;
      textRef.current = options.serverText;
      setText(options.serverText);
    }
  }, [options.serverText, options.serverRevision]);

  const send = useCallback(async () => {
    if (!dirty.current || !tabId) return;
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
      lastSaved.set(storageKey, { text: sending, revision: result.revision });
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
    }
  }, [sessionId, name, tabId, serverNow, storageKey, onConflict]);

  /** Saves now. Saves are queued, so only one is ever in flight and each uses the latest revision. */
  const save = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    chain.current = chain.current.then(send);
    return chain.current;
  }, [send]);

  useEffect(() => {
    const set = flushers.get(sessionId) ?? new Set();
    set.add(save);
    flushers.set(sessionId, set);
    return () => {
      set.delete(save);
    };
  }, [sessionId, save]);

  const change = useCallback(
    (next: string) => {
      if (!editable) return;
      // Edits after the deadline would make the whole save late and lose the edits before it.
      const deadline = deadlineRef.current;
      if (deadline && serverNow() >= Date.parse(deadline)) return;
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
      if (backup.text !== textRef.current) {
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
