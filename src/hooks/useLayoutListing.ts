// Saved layouts listing for the dashboard and the saved-layouts table (Phase 4f).
// Loaded fresh from the repository on every mount, and again when another tab
// writes layout storage, so counts are never stale.
import { useCallback, useEffect, useMemo, useState } from "react";
import { browserLayoutService } from "../services/line-balancing/layoutDocument.service.ts";
import { loadLayoutListing, type LayoutListing } from "../utils/line-balancing/savedLayouts.ts";
import type { RepositoryError } from "../types/pre-production/lineBalancingUi.types.ts";

export type ListingState = { kind: "loading" } | { kind: "ready"; listing: LayoutListing } | { kind: "error"; error: RepositoryError };

export function useLayoutListing() {
  const service = useMemo(() => browserLayoutService(), []);
  const [state, setState] = useState<ListingState>({ kind: "loading" });
  const reload = useCallback(async () => {
    const r = await loadLayoutListing(service);
    setState(r.ok ? { kind: "ready", listing: r.value } : { kind: "error", error: r.error });
  }, [service]);
  useEffect(() => {
    void reload();
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key.startsWith("nlb.")) void reload();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [reload]);
  return { state, reload, service };
}
