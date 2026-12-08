import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { BOOTSTRAP_PATH, TOKEN_COOKIE, TOKEN_HEADER } from "@/constants/security";
import { checkHostAndOrigin, checkLaunchToken, getLaunchToken } from "@/lib/security/guard";

// Security headers are set in next.config.ts via headers().
// This proxy guards every request: Host/Origin for all of them, plus the launch token for /api.

const PORT = Number(process.env.FDE_SIM_PORT ?? 3000);

function withTokenCookie(response: NextResponse, token: string) {
  response.cookies.set(TOKEN_COOKIE, token, { sameSite: "strict", path: "/", httpOnly: false });
  return response;
}

export function proxy(request: NextRequest) {
  const hostFailure = checkHostAndOrigin(
    request.headers.get("host"),
    request.headers.get("origin"),
    PORT
  );
  if (hostFailure) {
    return NextResponse.json(
      { error: hostFailure.message, code: hostFailure.code },
      { status: hostFailure.status }
    );
  }

  const token = getLaunchToken();
  const { pathname } = request.nextUrl;

  if (pathname === BOOTSTRAP_PATH) {
    return withTokenCookie(NextResponse.json({ ok: true }), token);
  }

  if (pathname.startsWith("/api/")) {
    const tokenFailure = checkLaunchToken(
      pathname,
      request.cookies.get(TOKEN_COOKIE)?.value,
      request.headers.get(TOKEN_HEADER),
      token
    );
    if (tokenFailure) {
      return NextResponse.json(
        { error: tokenFailure.message, code: tokenFailure.code },
        { status: tokenFailure.status }
      );
    }
    return NextResponse.next();
  }

  const response = NextResponse.next();
  if (request.cookies.get(TOKEN_COOKIE)?.value !== token) withTokenCookie(response, token);
  return response;
}

export const config = {
  matcher: "/:path*",
};
