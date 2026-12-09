import "server-only";
import { childLogger } from "@/lib/logger";
import { listScenarioIds, loadSeedManifest, scenarioStatus } from "./store";
import { InfraUnavailable, validateScenario } from "./validate";

const log = childLogger("validation-queue");
const INFRA_RETRY_MS = 15_000;

export interface QueueProgress {
  running: boolean;
  current: string | null;
  pending: string[];
  infraError: string | null;
}

interface QueueState {
  pending: string[];
  current: string | null;
  running: boolean;
  infraError: string | null;
  infraErrorAt: number;
}

const store = globalThis as unknown as {
  fdeSimValidationQueue?: QueueState;
  fdeSimGenerating?: Set<string>;
};

/** Scenarios the generator is still writing: the background queue leaves them alone. */
export function markGenerating(id: string) {
  store.fdeSimGenerating ??= new Set();
  store.fdeSimGenerating.add(id);
}

export function unmarkGenerating(id: string) {
  store.fdeSimGenerating?.delete(id);
}

export function isGenerating(id: string): boolean {
  return store.fdeSimGenerating?.has(id) ?? false;
}

function state(): QueueState {
  store.fdeSimValidationQueue ??= {
    pending: [],
    current: null,
    running: false,
    infraError: null,
    infraErrorAt: 0,
  };
  return store.fdeSimValidationQueue;
}

export function queueProgress(): QueueProgress {
  const s = state();
  return {
    running: s.running,
    current: s.current,
    pending: [...s.pending],
    infraError: s.infraError,
  };
}

async function work() {
  const s = state();
  if (s.running) return;
  s.running = true;
  try {
    while (s.pending.length > 0) {
      const id = s.pending.shift() as string;
      s.current = id;
      try {
        await validateScenario(id);
        s.infraError = null;
      } catch (error) {
        if (error instanceof InfraUnavailable) {
          // Nothing is recorded; the scenarios stay "not validated yet" and are retried later.
          s.infraError = error.message;
          s.infraErrorAt = Date.now();
          s.pending = [];
          break;
        }
        log.error({ err: error, scenario: id }, "validation crashed");
      }
    }
  } finally {
    s.current = null;
    s.running = false;
  }
}

export function enqueueValidation(id: string) {
  if (isGenerating(id)) return;
  const s = state();
  if (s.current !== id && !s.pending.includes(id)) s.pending.push(id);
  void work();
}

/** Queues every scenario without a result for its current hash and runner version. */
export async function ensureValidated(): Promise<void> {
  const s = state();
  if (s.infraError && Date.now() - s.infraErrorAt < INFRA_RETRY_MS) return;
  const manifest = await loadSeedManifest();
  for (const id of await listScenarioIds()) {
    const status = await scenarioStatus(id, manifest);
    if (!status.validation && !isGenerating(id)) enqueueValidation(id);
  }
}
