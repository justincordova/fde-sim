// Browser-side fetch wrapper for /api routes. Echoes the launch token cookie in a header,
// refreshes it once after a server restart, and announces when that fails.

import {
  BOOTSTRAP_PATH,
  SERVER_RESTARTED_EVENT,
  TOKEN_COOKIE,
  TOKEN_HEADER,
} from "@/constants/security";

/** Fired on window after a session starts or ends here, so widgets showing it reload. */
export const SESSIONS_CHANGED_EVENT = "fde-sim:sessions-changed";

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string | undefined;
  /** The full error body, for errors that carry more than a message (e.g. pre-flight failures). */
  readonly details: Record<string, unknown> | null;

  constructor(
    status: number,
    message: string,
    code?: string,
    details: Record<string, unknown> | null = null
  ) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function readTokenCookie(): string {
  const match = document.cookie.split("; ").find((c) => c.startsWith(`${TOKEN_COOKIE}=`));
  return match ? decodeURIComponent(match.slice(TOKEN_COOKIE.length + 1)) : "";
}

/** fetch, with the browser's bare "Failed to fetch" turned into something actionable. */
async function fetchOrExplain(path: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(path, init);
  } catch (error) {
    if (init.signal?.aborted || (error as Error).name === "AbortError") throw error;
    throw new ApiClientError(
      0,
      "Can't reach fde-sim. Check that it's still running and try again.",
      "network"
    );
  }
}

async function send(path: string, init: RequestInit): Promise<Response> {
  return fetchOrExplain(path, {
    ...init,
    credentials: "same-origin",
    headers: {
      ...(init.body === undefined ? {} : { "content-type": "application/json" }),
      ...init.headers,
      [TOKEN_HEADER]: readTokenCookie(),
    },
  });
}

async function toError(response: Response): Promise<ApiClientError> {
  const body = (await response.json().catch(() => null)) as
    | ({ error?: string; code?: string } & Record<string, unknown>)
    | null;
  return new ApiClientError(
    response.status,
    body?.error ?? `Request failed (${response.status})`,
    body?.code,
    body
  );
}

export async function api<T>(
  path: string,
  options: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; signal?: AbortSignal } = {}
): Promise<T> {
  const init: RequestInit = {
    method: options.method ?? "GET",
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  };
  let response = await send(path, init);
  if (response.status === 403) {
    const error = await toError(response);
    if (error.code !== "token") throw error;
    // A network failure here is handled like a refused bootstrap: the banner asks for a reload.
    const bootstrap = await fetch(BOOTSTRAP_PATH, { credentials: "same-origin" }).catch(() => null);
    if (bootstrap?.ok) response = await send(path, init);
    if (bootstrap?.ok && response.status === 403) {
      // Only a second token failure means a restart; any other 403 is that request's own error.
      const retried = await toError(response);
      if (retried.code !== "token") throw retried;
    }
    if (!bootstrap?.ok || response.status === 403) {
      window.dispatchEvent(new Event(SERVER_RESTARTED_EVENT));
      throw new ApiClientError(403, "The server restarted. Reload to continue.", "token");
    }
  }
  if (!response.ok) throw await toError(response);
  return (await response.json()) as T;
}
