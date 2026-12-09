import { describe, expect, it } from "vitest";
import { BLOCKED_KEYS, buildCliEnv } from "@/lib/providers/cli-env";

const source = {
  PATH: "/usr/bin",
  HOME: "/home/fde",
  LANG: "C.UTF-8",
  XDG_CONFIG_HOME: "/home/fde/.config",
  CLAUDE_CONFIG_DIR: "/home/fde/.claude",
  CLAUDE_CODE_OAUTH_TOKEN: "oat",
  CODEX_HOME: "/home/fde/.codex",
  ANTHROPIC_API_KEY: "sk-ant",
  ANTHROPIC_AUTH_TOKEN: "x",
  ANTHROPIC_BASE_URL: "http://proxy",
  OPENAI_API_KEY: "sk-openai",
  OPENAI_BASE_URL: "http://proxy",
  FDE_SIM_EXECUTOR_SECRET: "secret",
  NODE_OPTIONS: "--require evil",
} as unknown as NodeJS.ProcessEnv;

describe("buildCliEnv", () => {
  it("never passes provider keys or server secrets", () => {
    for (const cli of ["claude", "codex"] as const) {
      const env = buildCliEnv(cli, source);
      for (const key of BLOCKED_KEYS) expect(env).not.toHaveProperty(key);
      expect(env).not.toHaveProperty("FDE_SIM_EXECUTOR_SECRET");
      expect(env).not.toHaveProperty("NODE_OPTIONS");
    }
  });

  it("keeps basics and each CLI's own login variables only", () => {
    const claude = buildCliEnv("claude", source);
    expect(claude).toMatchObject({
      PATH: "/usr/bin",
      HOME: "/home/fde",
      XDG_CONFIG_HOME: "/home/fde/.config",
      CLAUDE_CONFIG_DIR: "/home/fde/.claude",
      CLAUDE_CODE_OAUTH_TOKEN: "oat",
    });
    expect(claude).not.toHaveProperty("CODEX_HOME");

    const codex = buildCliEnv("codex", source);
    expect(codex).toMatchObject({ CODEX_HOME: "/home/fde/.codex" });
    expect(codex).not.toHaveProperty("CLAUDE_CODE_OAUTH_TOKEN");
  });

  it("gives claude the token saved by signing in, unless the environment sets one", () => {
    const { CLAUDE_CODE_OAUTH_TOKEN: _, ...withoutToken } = source;
    expect(buildCliEnv("claude", withoutToken, "saved")).toMatchObject({
      CLAUDE_CODE_OAUTH_TOKEN: "saved",
    });
    expect(buildCliEnv("claude", source, "saved")).toMatchObject({
      CLAUDE_CODE_OAUTH_TOKEN: "oat",
    });
    expect(buildCliEnv("codex", withoutToken, "saved")).not.toHaveProperty(
      "CLAUDE_CODE_OAUTH_TOKEN"
    );
  });
});
