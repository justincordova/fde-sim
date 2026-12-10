/**
 * localStorage that never throws. Reading it can fail when storage is blocked (SecurityError) and
 * writing when it's full (QuotaExceededError); callers treat both as "nothing saved".
 */

export type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

function resolve(storage: StorageLike | undefined): StorageLike | null {
  if (storage) return storage;
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

export const safeStorage = {
  get(key: string, storage?: StorageLike): string | null {
    try {
      return resolve(storage)?.getItem(key) ?? null;
    } catch {
      return null;
    }
  },
  set(key: string, value: string, storage?: StorageLike): boolean {
    const target = resolve(storage);
    if (!target) return false;
    try {
      target.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  },
  remove(key: string, storage?: StorageLike): boolean {
    const target = resolve(storage);
    if (!target) return false;
    try {
      target.removeItem(key);
      return true;
    } catch {
      return false;
    }
  },
};
