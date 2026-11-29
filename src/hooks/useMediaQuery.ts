import { useSyncExternalStore } from "react";

/** True while the media query matches (SSR-safe; updates on change). */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mql = window.matchMedia?.(query);
      mql?.addEventListener("change", notify);
      return () => mql?.removeEventListener("change", notify);
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

/** Phones get a read-only board (approved Phase 4 decision 6). */
export const PHONE_QUERY = "(max-width: 767px)";
