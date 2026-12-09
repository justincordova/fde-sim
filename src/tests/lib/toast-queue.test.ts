import { describe, expect, it } from "vitest";
import {
  addToast,
  DEFAULT_DURATIONS,
  dismissToast,
  MAX_TOASTS,
  type Toast,
} from "@/lib/ui/toast-queue";

const add = (toasts: Toast[], title: string, extra: Partial<Parameters<typeof addToast>[1]> = {}) =>
  addToast(toasts, { kind: "success", title, ...extra }, `id-${title}`);

describe("toast queue", () => {
  it("uses a duration per kind, and lets loading toasts stay", () => {
    const [ok] = add([], "Saved");
    const [loading] = add([], "Grading", { kind: "loading" });
    const [sticky] = add([], "Sticky", { kind: "info", duration: null });
    expect(ok?.duration).toBe(DEFAULT_DURATIONS.success);
    expect(loading?.duration).toBeNull();
    expect(sticky?.duration).toBeNull();
  });

  it("replaces a toast with the same key in place and restarts its timer", () => {
    let toasts = add([], "Other");
    toasts = add(toasts, "Re-grading", { kind: "loading", key: "regrade" });
    toasts = add(toasts, "Re-graded", { kind: "success", key: "regrade" });
    expect(toasts.map((t) => t.title)).toEqual(["Other", "Re-graded"]);
    expect(toasts[1]).toMatchObject({ kind: "success", version: 1, id: "id-Re-grading" });
    expect(toasts[1]?.duration).toBe(DEFAULT_DURATIONS.success);
  });

  it("never shows more than the limit, dropping the oldest confirmation before errors", () => {
    let toasts = add([], "Error", { kind: "error" });
    for (const title of ["A", "B", "C"]) toasts = add(toasts, title);
    expect(toasts).toHaveLength(MAX_TOASTS);
    expect(toasts.map((t) => t.title)).toEqual(["Error", "B", "C"]);
  });

  it("drops the oldest when every toast is an error", () => {
    let toasts: Toast[] = [];
    for (const title of ["1", "2", "3", "4"]) toasts = add(toasts, title, { kind: "error" });
    expect(toasts.map((t) => t.title)).toEqual(["2", "3", "4"]);
  });

  it("dismisses by id or key", () => {
    let toasts = add([], "A");
    toasts = add(toasts, "B", { key: "b" });
    expect(dismissToast(toasts, "id-A").map((t) => t.title)).toEqual(["B"]);
    expect(dismissToast(toasts, "b").map((t) => t.title)).toEqual(["A"]);
  });
});
