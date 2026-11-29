import { useEffect } from "react";

// Phase 4d-4 (F8): while any drawer or dialog is open the page behind it does
// not scroll. Nested-safe: a counter; the previous body overflow value is
// restored only when the LAST overlay closes, so the page is never left locked.
let openCount = 0;
let previousOverflow = "";

export function lockScroll(): () => void {
  if (openCount === 0) {
    previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  openCount++;
  let released = false;
  return () => {
    if (released) return; // idempotent (StrictMode double cleanup safe)
    released = true;
    openCount = Math.max(0, openCount - 1);
    if (openCount === 0) document.body.style.overflow = previousOverflow;
  };
}

export function useScrollLock(active = true): void {
  useEffect(() => (active ? lockScroll() : undefined), [active]);
}
