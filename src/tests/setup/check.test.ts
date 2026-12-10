import { describe, expect, it } from "vitest";
import { defaultConfigFor, ModelNameSchema, RoleConfigSchema } from "@/lib/config/schema";
import { compareVersions, extractVersion, pickProvider } from "@/lib/setup/check";

const none = { available: false, detail: "" };
const yes = { available: true, detail: "" };

describe("setup helpers", () => {
  it("compares versions numerically", () => {
    expect(compareVersions("2.1.310", "2.1.99")).toBeGreaterThan(0);
    expect(compareVersions("0.139.0", "0.139.0")).toBe(0);
    expect(compareVersions("0.99.1", "0.139.0")).toBeLessThan(0);
  });

  it("extracts CLI versions", () => {
    expect(extractVersion("2.1.310 (Claude Code)")).toBe("2.1.310");
    expect(extractVersion("codex-cli 0.139.0")).toBe("0.139.0");
    expect(extractVersion("nothing")).toBeNull();
  });

  it("picks providers in preference order: claude-cli, codex-cli, anthropic-api, openai-api", () => {
    expect(
      pickProvider({
        "claude-cli": none,
        "codex-cli": yes,
        "anthropic-api": yes,
        "openai-api": yes,
      })
    ).toBe("codex-cli");
    expect(
      pickProvider({
        "claude-cli": none,
        "codex-cli": none,
        "anthropic-api": none,
        "openai-api": yes,
      })
    ).toBe("openai-api");
    expect(
      pickProvider({
        "claude-cli": none,
        "codex-cli": none,
        "anthropic-api": none,
        "openai-api": none,
      })
    ).toBeNull();
  });
});

describe("role config", () => {
  it("defaults never use Fable and validate", () => {
    for (const provider of ["claude-cli", "codex-cli", "anthropic-api", "openai-api"] as const) {
      const config = defaultConfigFor(provider);
      expect(RoleConfigSchema.safeParse(config).success).toBe(true);
      expect(JSON.stringify(config).toLowerCase()).not.toContain("fable");
    }
    expect(defaultConfigFor("claude-cli").roles).toMatchObject({
      client: { model: "haiku" },
      coach: { model: "haiku" },
      grader: { model: "sonnet" },
      generator: { model: "opus" },
    });
  });

  it("rejects model names that a CLI could read as a flag", () => {
    expect(ModelNameSchema.safeParse("--dangerously-skip-permissions").success).toBe(false);
    expect(ModelNameSchema.safeParse("claude-opus-5-5").success).toBe(true);
    expect(ModelNameSchema.safeParse("gpt-6.2-sol").success).toBe(true);
  });
});
