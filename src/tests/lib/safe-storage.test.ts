import { describe, expect, it } from "vitest";
import { backoffDelay, POLL_MS, SAVE_RETRY_MS } from "@/lib/ui/backoff";
import { type StorageLike, safeStorage } from "@/lib/ui/safe-storage";

function memoryStorage(): StorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

function throwingStorage(name: string): StorageLike {
  const fail = () => {
    throw new DOMException("blocked", name);
  };
  return { getItem: fail, setItem: fail, removeItem: fail };
}

describe("safeStorage", () => {
  it("reads, writes and removes through working storage", () => {
    const storage = memoryStorage();
    expect(safeStorage.get("k", storage)).toBeNull();
    expect(safeStorage.set("k", "v", storage)).toBe(true);
    expect(safeStorage.get("k", storage)).toBe("v");
    expect(safeStorage.remove("k", storage)).toBe(true);
    expect(safeStorage.get("k", storage)).toBeNull();
  });

  it("returns null or false instead of throwing when storage is blocked or full", () => {
    for (const storage of [
      throwingStorage("SecurityError"),
      throwingStorage("QuotaExceededError"),
    ]) {
      expect(safeStorage.get("k", storage)).toBeNull();
      expect(safeStorage.set("k", "v", storage)).toBe(false);
      expect(safeStorage.remove("k", storage)).toBe(false);
    }
  });

  it("does nothing outside the browser", () => {
    expect(safeStorage.get("k")).toBeNull();
    expect(safeStorage.set("k", "v")).toBe(false);
    expect(safeStorage.remove("k")).toBe(false);
  });
});

describe("backoffDelay", () => {
  it("follows the save retry schedule and keeps retrying at the cap", () => {
    expect([0, 1, 2, 3, 4, 10].map((n) => backoffDelay(SAVE_RETRY_MS, n))).toEqual([
      2_000, 5_000, 15_000, 30_000, 30_000, 30_000,
    ]);
  });

  it("slows polling from 10 s to 30 s to 60 s and back to 10 s after a success", () => {
    expect([0, 1, 2, 5].map((n) => backoffDelay(POLL_MS, n))).toEqual([
      10_000, 30_000, 60_000, 60_000,
    ]);
    expect(backoffDelay(POLL_MS, -1)).toBe(10_000);
  });
});
