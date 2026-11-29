import { useSyncExternalStore } from "react";

/**
 * True while the media query matches. Listens to the query's own `change`
 * event AND to window `resize` (Phase 4d-4 fix: a resize did not always reach
 * the hook through `change`, leaving the phone board editable). Older Safari's
 * `addListener` is supported too.
 */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (notify) => {
      const mql = window.matchMedia?.(query);
      if (mql?.addEventListener) mql.addEventListener("change", notify);
      else mql?.addListener?.(notify);
      window.addEventListener("resize", notify);
      return () => {
        if (mql?.removeEventListener) mql.removeEventListener("change", notify);
        else mql?.removeListener?.(notify);
        window.removeEventListener("resize", notify);
      };
    },
    () => window.matchMedia?.(query).matches ?? false,
    () => false,
  );
}

/** Phones get a read-only board (approved Phase 4 decision 6). */
export const PHONE_QUERY = "(max-width: 767px)";
