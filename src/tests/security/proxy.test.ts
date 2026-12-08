import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { TOKEN_COOKIE, TOKEN_HEADER } from "@/constants/security";
import { getLaunchToken } from "@/lib/security/guard";
import { proxy } from "@/proxy";

function apiRoutes(dir = path.resolve(__dirname, "../../app/api")): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) return apiRoutes(full);
    if (name !== "route.ts") return [];
    const rel = path.relative(path.resolve(__dirname, "../../app"), path.dirname(full));
    return [
      `/${rel
        .split(path.sep)
        .join("/")
        .replace(/\[([^\]]+)\]/g, "x")}`,
    ];
  });
}

function request(pathname: string, headers: Record<string, string>, method = "GET") {
  return new NextRequest(`http://127.0.0.1:3000${pathname}`, { method, headers });
}

const routes = apiRoutes();

describe("proxy", () => {
  it("finds the API routes to check", () => {
    expect(routes).toContain("/api/setup");
    expect(routes).toContain("/api/config");
  });

  it.each(routes)("%s rejects requests without the launch token (GET and POST)", async (route) => {
    for (const method of ["GET", "POST"]) {
      const response = proxy(request(route, { host: "127.0.0.1:3000" }, method));
      expect(response.status).toBe(403);
      expect((await response.json()).code).toBe("token");
    }
  });

  it.each(routes)("%s accepts the launch token", (route) => {
    const token = getLaunchToken();
    const response = proxy(
      request(route, {
        host: "127.0.0.1:3000",
        cookie: `${TOKEN_COOKIE}=${token}`,
        [TOKEN_HEADER]: token,
      })
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("x-middleware-next")).toBe("1");
  });

  it("rejects a rebinding Host even with a valid token", async () => {
    const token = getLaunchToken();
    const response = proxy(
      request("/api/setup", {
        host: "attacker.example:3000",
        cookie: `${TOKEN_COOKIE}=${token}`,
        [TOKEN_HEADER]: token,
      })
    );
    expect((await response.json()).code).toBe("host");
  });

  it("guards pages by Host too, and sets the token cookie on them", () => {
    expect(proxy(request("/settings", { host: "evil.example:3000" })).status).toBe(403);
    const ok = proxy(request("/settings", { host: "localhost:3000" }));
    expect(ok.cookies.get(TOKEN_COOKIE)?.value).toBe(getLaunchToken());
  });

  it("bootstrap issues the cookie after the Host/Origin check", () => {
    const ok = proxy(
      request("/api/bootstrap", { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" })
    );
    expect(ok.cookies.get(TOKEN_COOKIE)?.value).toBe(getLaunchToken());
    const crossSite = proxy(
      request("/api/bootstrap", { host: "127.0.0.1:3000", origin: "https://evil.example" })
    );
    expect(crossSite.status).toBe(403);
  });
});
