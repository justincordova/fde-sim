"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicSession } from "@/lib/sessions/view";
import { backoffDelay, POLL_MS, SAVE_RETRY_MS } from "@/lib/ui/backoff";
import { safeStorage } from "@/lib/ui/safe-storage";
import { ApiClientError, api } from "@/utils/api-client";

/** Only quick round trips measure the clock offset well: half of a 40 s AI call is a 20 s error. */
const MAX_OFFSET_RTT_MS = 1_000;

/** Loads a session, keeps it fresh, and tracks the offset between this browser's clock and the server's. */
export function useSession(id: string) {
  const [session, setSession] = useState<PublicSession | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const offsetRef = useRef(0);
  const offsetMeasured = useRef(false);
  const appliedAt = useRef(0);
  // Per page load, never from sessionStorage: duplicated tabs copy sessionStorage, and two tabs
  // sharing an id would defeat conflict detection.
  const [tabId, setTabId] = useState("");

  useEffect(() => setTabId(crypto.randomUUID().slice(0, 12)), []);

  /**
   * Applies a response unless a snapshot read later on the server was already applied. Ordering by
   * server read time, not send order, keeps a slow AI reply from being dropped by a poll sent
   * while it was running.
   */
  const accept = useCallback((next: PublicSession, sentAt: number) => {
    const readAt = Date.parse(next.serverNow);
    if (readAt < appliedAt.current) return;
    appliedAt.current = readAt;
    const receivedAt = Date.now();
    const rtt = receivedAt - sentAt;
    if (rtt <= MAX_OFFSET_RTT_MS || !offsetMeasured.current) {
      offsetRef.current = Date.parse(next.serverNow) - (sentAt + receivedAt) / 2;
      offsetMeasured.current = true;
    }
    setSession(next);
  }, []);

  /** Loads the session now. Resolves false when the server couldn't be reached or failed. */
  const refresh = useCallback(async (): Promise<boolean> => {
    const sentAt = Date.now();
    try {
      accept(await api<PublicSession>(`/api/sessions/${id}`), sentAt);
      setError(null);
      return true;
    } catch (err) {
      setError((err as Error).message);
      const status = err instanceof ApiClientError ? err.status : 0;
      return !(status === 0 || status >= 500);
    }
  }, [id, accept]);

  /**
   * Runs a mutating call that returns the updated session. Pending edits are saved first; with
   * `requireSaved` (handing work in), a save that fails stops the call.
   */
  const mutate = useCallback(
    async (path: string, body: unknown, options: { requireSaved?: boolean } = {}) => {
      const failed = await flushDeliverables(id);
      if (options.requireSaved && failed.length > 0) {
        throw new Error(`Couldn't save ${failed.join(" and ")}. Nothing was handed in yet.`);
      }
      const sentAt = Date.now();
      const next = await api<PublicSession>(path, { method: "POST", body });
      accept(next, sentAt);
      return next;
    },
    [id, accept]
  );

  // Polls every 10 s, backing off to 30 s and 60 s while the server is unreachable.
  useEffect(() => {
    let cancelled = false;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const reached = await refresh();
      if (cancelled) return;
      failures = reached ? 0 : failures + 1;
      timer = setTimeout(() => void tick(), backoffDelay(POLL_MS, failures));
    };
    void tick();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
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
  name: "plan" | "note" | "serverPy";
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
    const raw = safeStorage.get(storageKey);
    if (raw) return (JSON.parse(raw) as { text: string }).text;
  } catch {
    // An unreadable backup is ignored here; the editor discards it when it mounts.
  }
  const cached = lastSaved.get(storageKey);
  return cached && cached.revision > server.revision ? cached.text : server.text;
}

/**
 * `error` is a network or server failure worth retrying; `rejected` is a request the server
 * refused (too large, bad input), which retrying won't fix.
 */
type SendOutcome = "idle" | "saved" | "conflict" | "locked" | "error" | "rejected";

const isFailure = (outcome: SendOutcome) =>
  outcome === "error" || outcome === "rejected" || outcome === "conflict";

const FILE_LABELS: Record<SaverOptions["name"], string> = {
  plan: "the plan",
  note: "the client note",
  serverPy: "server.py",
};

interface Flusher {
  label: string;
  flush: () => Promise<SendOutcome>;
  /** The last save error, for the hand-in message. */
  lastError: () => string | null;
}

/** Every mounted deliverable's flush, so a transition can save first. */
const flushers = new Map<string, Set<Flusher>>();

/** Saves every mounted deliverable now and describes each save that failed. */
export async function flushDeliverables(sessionId: string): Promise<string[]> {
  const entries = [...(flushers.get(sessionId) ?? [])];
  const outcomes = await Promise.all(entries.map((entry) => entry.flush()));
  return entries
    .filter((_, i) => isFailure(outcomes[i] as SendOutcome))
    .map((entry) => `${entry.label} (${entry.lastError() ?? "the save failed"})`);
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
  const chain = useRef<Promise<SendOutcome>>(Promise.resolve("idle"));
  const retries = useRef(0);
  const lastOutcome = useRef<SendOutcome>("idle");
  const retryRef = useRef<() => void>(() => undefined);
  const mounted = useRef(true);
  const messageRef = useRef<string | null>(null);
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

  const send = useCallback(async (): Promise<SendOutcome> => {
    if (!dirty.current || !tabId) return "idle";
    dirty.current = false;
    const sending = textRef.current;
    setState("saving");
    let result: { revision: number };
    try {
      result = await api<{ revision: number }>(`/api/sessions/${sessionId}/deliverables/${name}`, {
        method: "PUT",
        body: {
          text: sending,
          baseRevision: revisionRef.current,
          tabId,
          createdAt: editedAtRef.current || serverNow(),
        },
      });
    } catch (err) {
      dirty.current = true;
      const error = err as ApiClientError;
      setMessage(error.message);
      messageRef.current = error.message;
      if (error.code === "conflict") {
        onConflict();
        setState("error");
        return "conflict";
      }
      if (error.code === "time" || error.code === "locked") {
        dirty.current = false;
        setState("locked");
        return "locked";
      }
      setState("error");
      // Network failures (no status) and server errors are worth retrying; a 4xx isn't.
      const status = err instanceof ApiClientError ? err.status : 0;
      return status === 0 || status === 408 || status === 429 || status >= 500
        ? "error"
        : "rejected";
    }
    revisionRef.current = result.revision;
    lastSaved.set(storageKey, { text: sending, revision: result.revision });
    // Edits typed while this save was in flight keep their backup, now based on this revision,
    // so a reload doesn't mistake them for edits older than the saved text. The backup is best
    // effort: failing to write it doesn't undo the save.
    if (textRef.current === sending) safeStorage.remove(storageKey);
    else
      safeStorage.set(
        storageKey,
        JSON.stringify({ text: textRef.current, at: Date.now(), base: result.revision })
      );
    setState(dirty.current ? "unsaved" : "saved");
    setMessage(null);
    messageRef.current = null;
    retries.current = 0;
    return "saved";
  }, [sessionId, name, tabId, serverNow, storageKey, onConflict]);

  /** Saves now. Saves are queued, so only one is ever in flight and each uses the latest revision. */
  const save = useCallback((): Promise<SendOutcome> => {
    if (timer.current) clearTimeout(timer.current);
    chain.current = chain.current.then(send).then((outcome) => {
      if (outcome !== "idle") lastOutcome.current = outcome;
      // A network or server error keeps retrying by itself (2, 5, 15, then every 30 s), so edits
      // don't wait for the next keystroke. Only while mounted: a retry from an editor that's gone
      // could overwrite newer text.
      if (outcome === "error" && mounted.current) {
        const delay = backoffDelay(SAVE_RETRY_MS, retries.current++);
        timer.current = setTimeout(() => retryRef.current(), delay);
      }
      return outcome;
    });
    return chain.current;
  }, [send]);

  useEffect(() => {
    retryRef.current = () => void save();
  }, [save]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Hiding a tab right after typing saves now instead of after the debounce. A failure isn't
      // retried from here: the backup is restored and saved when the editor mounts again.
      if (timer.current) {
        clearTimeout(timer.current);
        if (dirty.current) retryRef.current();
      }
    };
  }, []);

  // Coming back online or to this tab saves pending edits now instead of waiting out the backoff.
  // Not after a conflict or a rejected save: retrying those can't succeed.
  useEffect(() => {
    const saveNow = () => {
      if (!dirty.current || !mounted.current) return;
      if (lastOutcome.current === "conflict" || lastOutcome.current === "rejected") return;
      retries.current = 0;
      void save();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") saveNow();
    };
    window.addEventListener("online", saveNow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", saveNow);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [save]);

  useEffect(() => {
    const set = flushers.get(sessionId) ?? new Set();
    const entry: Flusher = {
      label: FILE_LABELS[name],
      flush: save,
      lastError: () => messageRef.current,
    };
    set.add(entry);
    flushers.set(sessionId, set);
    return () => {
      set.delete(entry);
    };
  }, [sessionId, name, save]);

  const change = useCallback(
    (next: string) => {
      if (!editable) return;
      // Edits after the deadline would make the whole save late and lose the edits before it.
      const deadline = deadlineRef.current;
      if (deadline && serverNow() >= Date.parse(deadline)) return;
      textRef.current = next;
      editedAtRef.current = serverNow();
      dirty.current = true;
      retries.current = 0;
      setText(next);
      setState("unsaved");
      // The save is scheduled before the backup is written, so a failing backup never stops it.
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void save(), DEBOUNCE_MS);
      safeStorage.set(
        storageKey,
        JSON.stringify({ text: next, at: Date.now(), base: revisionRef.current })
      );
    },
    [editable, serverNow, storageKey, save]
  );

  // Restore edits that never reached the server (for example after the server restarted).
  // Runs once per deliverable, so it deliberately ignores later changes to the server text.
  // biome-ignore lint/correctness/useExhaustiveDependencies: restore only on mount
  useEffect(() => {
    if (!editable) return;
    const raw = safeStorage.get(storageKey);
    if (!raw) return;
    try {
      const backup = JSON.parse(raw) as { text: string; base?: number };
      if (backup.text === textRef.current) {
        safeStorage.remove(storageKey);
      } else if (backup.base !== undefined && revisionRef.current > backup.base) {
        // Saved again elsewhere since these edits were made: restoring would overwrite that.
        safeStorage.remove(storageKey);
        setMessage(
          "Older unsaved edits weren't restored, because this was saved again since then."
        );
      } else {
        change(backup.text);
        setMessage("Restored edits that hadn't been saved yet.");
      }
    } catch {
      safeStorage.remove(storageKey);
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
