import { describe, expect, it } from "vitest";
import { clampSplit, sanitizeOpen, toggleTab } from "@/lib/ui/tab-layout";

describe("toggleTab", () => {
  it("opens the first tab full width and splits with the second on the right", () => {
    expect(toggleTab([], "files")).toEqual(["files"]);
    expect(toggleTab(["files"], "client")).toEqual(["files", "client"]);
  });

  it("replaces the right pane when a third tab is opened", () => {
    expect(toggleTab(["files", "client"], "plan")).toEqual(["files", "plan"]);
  });

  it("closing one pane lets the other fill the screen, and both can be hidden", () => {
    expect(toggleTab(["files", "client"], "files")).toEqual(["client"]);
    expect(toggleTab(["client"], "client")).toEqual([]);
  });
});

describe("clampSplit", () => {
  it("keeps the divider between 25% and 75%", () => {
    expect(clampSplit(10)).toBe(25);
    expect(clampSplit(90)).toBe(75);
    expect(clampSplit(41.234)).toBe(41.2);
    expect(clampSplit(Number.NaN)).toBe(50);
  });
});

describe("sanitizeOpen", () => {
  it("drops unknown and duplicate tabs and keeps at most two", () => {
    expect(
      sanitizeOpen(["files", "x", "files", "plan", "note"], ["files", "plan", "note"])
    ).toEqual(["files", "plan"]);
    expect(sanitizeOpen("files", ["files"])).toBeNull();
  });
});
