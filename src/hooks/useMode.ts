// Light / dark mode (nidleweb-react convention: <html data-theme>).
// Storage access is wrapped: private mode or blocked storage never breaks the app.
import { useCallback, useEffect, useState } from "react";
import {
  readStoredTheme,
  resolveTheme,
  toggleTheme,
  writeStoredTheme,
  type ThemeMode,
} from "../utils/app/themePreference.ts";

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function prefersDark(): boolean {
  try {
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  } catch {
    return false;
  }
}

export function initialTheme(): ThemeMode {
  return resolveTheme(readStoredTheme(safeLocalStorage()), prefersDark());
}

/** Sets data-theme before React renders, so the first paint has the right colours. */
export function applyInitialTheme(): void {
  document.documentElement.setAttribute("data-theme", initialTheme());
}

export function useMode(): { mode: ThemeMode; toggle: () => void } {
  const [mode, setMode] = useState<ThemeMode>(initialTheme);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", mode);
  }, [mode]);

  const toggle = useCallback(() => {
    setMode((current) => {
      const next = toggleTheme(current);
      writeStoredTheme(safeLocalStorage(), next);
      return next;
    });
  }, []);

  return { mode, toggle };
}
