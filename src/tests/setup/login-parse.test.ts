import { describe, expect, it } from "vitest";
import {
  parseClaudeToken,
  parseClaudeUrl,
  parseCodexDevice,
  stripTerminal,
  tail,
} from "@/lib/setup/login-parse";

const ESC = "\x1b";
const BEL = "\x07";

describe("sign-in output parsing", () => {
  it("strips colors, cursor moves and hyperlinks", () => {
    expect(
      stripTerminal(`${ESC}[1mBold${ESC}[0m ${ESC}]8;;https://x.test${BEL}link${ESC}]8;;${BEL}\r\n`)
    ).toBe("Bold link\n");
  });

  it("reads Codex's device link and one-time code", () => {
    const out = `Welcome to Codex\n1. Open this link\n   ${ESC}[94mhttps://auth.openai.com/codex/device${ESC}[0m\n\n2. Enter this one-time code (expires in 15 minutes)\n   ${ESC}[1mSA5S-ADUEP${ESC}[0m\n`;
    expect(parseCodexDevice(out)).toEqual({
      url: "https://auth.openai.com/codex/device",
      code: "SA5S-ADUEP",
    });
    expect(parseCodexDevice("Welcome to Codex\n")).toBeNull();
  });

  it("reads Claude's sign-in link whole from the hyperlink escape", () => {
    const url =
      "https://claude.com/cai/oauth/authorize?code=true&client_id=abc&redirect_uri=https%3A%2F%2Fplatform.claude.com%2Foauth%2Fcode%2Fcallback&state=xyz";
    const out = `Browser didn't open? Use the url below\r\n${ESC}]8;id=1;${url}${BEL}${url.slice(0, 40)}${ESC}]8;;${BEL}\r\nPaste code here if prompted >`;
    expect(parseClaudeUrl(out)).toBe(url);
    expect(parseClaudeUrl("nothing here")).toBeNull();
  });

  it("finds the token Claude prints, and nothing else", () => {
    const token = `sk-ant-oat01-${"a".repeat(40)}_-B9`;
    expect(parseClaudeToken(`Your token:\r\n${ESC}[32m${token}${ESC}[0m\r\nStore it safely`)).toBe(
      token
    );
    expect(parseClaudeToken("sk-ant-api03-notatoken")).toBeNull();
  });

  it("keeps the last meaningful lines for errors", () => {
    expect(tail("a\n\n b \nc\nd\ne\n", 2)).toBe("d e");
  });
});
