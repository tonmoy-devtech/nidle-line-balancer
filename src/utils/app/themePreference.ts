// ─── Light / dark theme preference (Phase 4a) ───────────────────────────────
// Same convention as nidleweb-react: <html data-theme="light|dark">.
// The stored value is untrusted (private mode, cleared or hand-edited
// storage), so it is parsed defensively and never throws.

export type ThemeMode = "light" | "dark";

export const THEME_STORAGE_KEY = "nlb.theme";

/** A stored value is only accepted if it is exactly "light" or "dark". */
export function parseStoredTheme(value: unknown): ThemeMode | null {
  return value === "light" || value === "dark" ? value : null;
}

/** Stored choice wins; otherwise follow the operating-system preference. */
export function resolveTheme(stored: unknown, prefersDark: boolean): ThemeMode {
  return parseStoredTheme(stored) ?? (prefersDark ? "dark" : "light");
}

export function toggleTheme(mode: ThemeMode): ThemeMode {
  return mode === "dark" ? "light" : "dark";
}

/** Minimal storage interface so the hook can be given any (or no) storage. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** Reads the stored theme; any storage failure counts as "no stored value". */
export function readStoredTheme(storage: KeyValueStorage | null | undefined): ThemeMode | null {
  try {
    return parseStoredTheme(storage?.getItem(THEME_STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Saves the theme; returns false (and never throws) when storage is unavailable. */
export function writeStoredTheme(storage: KeyValueStorage | null | undefined, mode: ThemeMode): boolean {
  try {
    if (!storage) return false;
    storage.setItem(THEME_STORAGE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}
