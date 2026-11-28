// ─── Key-value store (Phase 4b) ─────────────────────────────────────────────
// The only thing the layout repository needs from storage. Implemented by the
// browser's localStorage and by an in-memory store for tests, which can be told
// to fail (quota, unavailable, the n-th write) to test every failure path.

import type { KeyValueStorage } from "../../../utils/app/themePreference.ts";

export interface KeyValueStore extends KeyValueStorage {
  removeItem(key: string): void;
  /** All keys currently stored. */
  keys(): string[];
}

/** True for the quota error of every major browser (and the memory store). */
export function isQuotaError(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  const e = error as { name?: unknown; code?: unknown };
  return e.name === "QuotaExceededError" || e.name === "NS_ERROR_DOM_QUOTA_REACHED" || e.code === 22 || e.code === 1014;
}

/**
 * The browser's localStorage, or null when it cannot be used at all (blocked
 * cookies / site data, some private modes, non-browser runtime).
 */
export function browserStore(): KeyValueStore | null {
  try {
    const ls = globalThis.localStorage;
    if (!ls) return null;
    const probe = "nlb.__probe__";
    ls.setItem(probe, "1");
    ls.removeItem(probe);
    return {
      getItem: (key) => ls.getItem(key),
      setItem: (key, value) => ls.setItem(key, value),
      removeItem: (key) => ls.removeItem(key),
      keys: () => {
        const out: string[] = [];
        for (let i = 0; i < ls.length; i++) {
          const k = ls.key(i);
          if (k !== null) out.push(k);
        }
        return out;
      },
    };
  } catch {
    return null;
  }
}

export interface MemoryStoreOptions {
  /** Max total characters (keys + values), like a browser quota. */
  quotaChars?: number;
  /** Every call throws (storage unavailable). */
  unavailable?: boolean;
  /** Called before each write; return an Error to make that write throw. */
  failWrite?: (key: string, writeIndex: number) => Error | null;
}

export interface MemoryStore extends KeyValueStore {
  readonly data: Map<string, string>;
  /** Successful setItem / removeItem calls. */
  writeCount: number;
  options: MemoryStoreOptions;
  snapshot(): Record<string, string>;
}

export function quotaError(): Error {
  const err = new Error("The quota has been exceeded.");
  err.name = "QuotaExceededError";
  return err;
}

export function createMemoryStore(initial: Record<string, string> = {}, options: MemoryStoreOptions = {}): MemoryStore {
  const data = new Map(Object.entries(initial));
  let attempts = 0;
  const guard = () => {
    if (store.options.unavailable) throw new Error("SecurityError: storage is disabled");
  };
  const used = () => [...data].reduce((s, [k, v]) => s + k.length + v.length, 0);
  const store: MemoryStore = {
    data,
    writeCount: 0,
    options,
    getItem(key) {
      guard();
      return data.has(key) ? (data.get(key) as string) : null;
    },
    setItem(key, value) {
      guard();
      const failure = store.options.failWrite?.(key, attempts++) ?? null;
      if (failure) throw failure;
      const quota = store.options.quotaChars;
      const previous = data.get(key);
      const next = used() - (previous === undefined ? 0 : key.length + previous.length) + key.length + value.length;
      if (quota !== undefined && next > quota) throw quotaError();
      data.set(key, String(value));
      store.writeCount++;
    },
    removeItem(key) {
      guard();
      const failure = store.options.failWrite?.(key, attempts++) ?? null;
      if (failure) throw failure;
      data.delete(key);
      store.writeCount++;
    },
    keys() {
      guard();
      return [...data.keys()];
    },
    snapshot() {
      return Object.fromEntries(data);
    },
  };
  return store;
}

/**
 * Writes several keys as one unit: if any write fails, every key already
 * written is put back to its previous value (or removed). Returns the error,
 * or null on success. `rollbackFailed` is set when the store also refused the
 * rollback (storage broken); the repository then rebuilds its index on read.
 */
export function writeAtomically(
  store: KeyValueStore,
  writes: readonly { key: string; value: string | null }[],
): { error: unknown; rollbackFailed: boolean } | null {
  const previous: { key: string; value: string | null }[] = [];
  try {
    for (const w of writes) {
      previous.push({ key: w.key, value: store.getItem(w.key) });
      if (w.value === null) store.removeItem(w.key);
      else store.setItem(w.key, w.value);
    }
    return null;
  } catch (error) {
    let rollbackFailed = false;
    for (const p of previous.reverse()) {
      try {
        if (p.value === null) store.removeItem(p.key);
        else store.setItem(p.key, p.value);
      } catch {
        rollbackFailed = true;
      }
    }
    return { error, rollbackFailed };
  }
}
