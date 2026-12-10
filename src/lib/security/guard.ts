// Pure request checks used by src/proxy.ts. No server-only imports: the proxy bundle
// must stay small and these functions are unit-tested directly.

import { BOOTSTRAP_PATH } from "@/constants/security";

export type GuardFailure = { status: 403; code: "host" | "origin" | "token"; message: string };

export function allowedHosts(port: number): string[] {
  return [`127.0.0.1:${port}`, `localhost:${port}`];
}

/**
 * Blocks DNS rebinding (unexpected Host) and cross-site requests (unexpected Origin).
 * Applies to every request, pages included.
 */
export function checkHostAndOrigin(
  host: string | null,
  origin: string | null,
  port: number
): GuardFailure | null {
  const hosts = allowedHosts(port);
  if (!host || !hosts.includes(host.toLowerCase())) {
    return { status: 403, code: "host", message: `Open fde-sim at http://127.0.0.1:${port}` };
  }
  if (origin !== null && origin !== `http://${host.toLowerCase()}`) {
    return { status: 403, code: "origin", message: "Cross-site requests are not allowed" };
  }
  return null;
}

function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** True when both the cookie and the header carry the server's launch token. */
export function hasLaunchToken(
  cookieToken: string | undefined,
  headerToken: string | null,
  serverToken: string
): boolean {
  return Boolean(
    cookieToken &&
      headerToken &&
      safeEqual(cookieToken, serverToken) &&
      safeEqual(headerToken, serverToken)
  );
}

/** Every /api route except the bootstrap endpoint needs the launch token in both the cookie and the header. */
export function checkLaunchToken(
  pathname: string,
  cookieToken: string | undefined,
  headerToken: string | null,
  serverToken: string
): GuardFailure | null {
  if (!pathname.startsWith("/api/") || pathname === BOOTSTRAP_PATH) return null;
  if (hasLaunchToken(cookieToken, headerToken, serverToken)) return null;
  return { status: 403, code: "token", message: "Missing or stale launch token" };
}

/** One token per server process, shared across hot reloads through globalThis. */
export function getLaunchToken(): string {
  const store = globalThis as unknown as { fdeSimLaunchToken?: string };
  store.fdeSimLaunchToken ??= `${crypto.randomUUID()}${crypto.randomUUID()}`.replaceAll("-", "");
  return store.fdeSimLaunchToken;
}
