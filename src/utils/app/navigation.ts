// ─── Application routes and navigation ──────────────────────────────────────
// Single source for every route path, page title and sidebar entry
// (docs/phase-4/phase-4-ui-architecture-plan.md §4).
// Pure data + functions — no React — so it is unit-tested with node:test.

export type NavIcon = "dashboard" | "newLayout" | "layouts" | "data" | "settings" | "engine";
export type LayoutView = "suggest" | "board" | "analytics" | "review";

export interface RouteInfo {
  key: string;
  /** react-router path pattern. */
  path: string;
  title: string;
  /** Plan screen number (§4), when it is one of the 13 required screens. */
  screen?: number;
  description: string;
}

export const ROUTES = {
  dashboard: { key: "dashboard", path: "/", title: "Dashboard", screen: 1, description: "Layout counts, recent layouts and a quick start." },
  newLayout: { key: "newLayout", path: "/layouts/new", title: "New layout", screen: 2, description: "Four steps: style & line, operations, resources, then AI Suggest or manual start." },
  savedLayouts: { key: "savedLayouts", path: "/layouts", title: "Saved layouts", screen: 13, description: "Every layout version with status, KPIs, search, filters and version history." },
  suggest: { key: "suggest", path: "/layouts/:id/suggest", title: "AI Suggest", screen: 5, description: "AI Suggest for a saved layout: run on its stored data and current settings, apply an alternative to the draft (one undo step). New layouts run AI Suggest in the wizard's step 4." },
  board: { key: "board", path: "/layouts/:id/board", title: "Layout board", screen: 7, description: "Manual editing with live KPIs, constraint checks and explanations." },
  analytics: { key: "analytics", path: "/layouts/:id/analytics", title: "KPI & workload analytics", screen: 11, description: "Workload control chart, operator loads, skill heat-map and a settings what-if (apply / discard)." },
  review: { key: "review", path: "/layouts/:id/review", title: "Review & approve", screen: 12, description: "Approval checklist, engine findings, workstations and the approval record." },
  settings: { key: "settings", path: "/settings", title: "Rules & settings", description: "The provisional business rules the optimizer uses, and the backup of layouts saved in this browser." },
  data: { key: "data", path: "/data", title: "Master data", description: "Read-only styles, operation breakdowns, operators, machines and lines." },
  engineCheck: { key: "engineCheck", path: "/engine-check", title: "Engine check", description: "Runs the audited engine and the layout-storage self-test in this browser." },
} as const satisfies Record<string, RouteInfo>;

export type RouteKey = keyof typeof ROUTES;

export interface NavItem {
  route: RouteKey;
  label: string;
  icon: NavIcon;
}

/** Sidebar entries, in order. Layout-specific screens are reached from a layout. */
export const NAV_ITEMS: readonly NavItem[] = [
  { route: "dashboard", label: "Dashboard", icon: "dashboard" },
  { route: "newLayout", label: "New layout", icon: "newLayout" },
  { route: "savedLayouts", label: "Saved layouts", icon: "layouts" },
  { route: "data", label: "Master data", icon: "data" },
  { route: "settings", label: "Rules & settings", icon: "settings" },
  // Hidden from the UI for now; uncomment together with its route in router.tsx.
  // { route: "engineCheck", label: "Engine check", icon: "engine" },
];

/** Routes kept in ROUTES but not mounted in the router (hidden from the UI). */
export const HIDDEN_ROUTE_KEYS: ReadonlySet<string> = new Set(["engineCheck"]);

/** Path of a layout-specific screen, with the id safely encoded. */
export function layoutPath(id: string, view: LayoutView): string {
  return `/layouts/${encodeURIComponent(id)}/${view}`;
}

const splitPath = (p: string): string[] => p.split("/").filter((s) => s.length > 0);

/** Matches a concrete pathname against a pattern with `:param` segments. */
export function matchRoute(pattern: string, pathname: string): Record<string, string> | null {
  const a = splitPath(pattern);
  const b = splitPath(pathname);
  if (a.length !== b.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < a.length; i++) {
    const seg = a[i] as string;
    const val = b[i] as string;
    if (seg.startsWith(":")) {
      try {
        params[seg.slice(1)] = decodeURIComponent(val);
      } catch {
        return null;
      }
    } else if (seg !== val) {
      return null;
    }
  }
  return params;
}

/** The route a pathname belongs to (static paths win over `:param` paths), or null. */
export function findRoute(pathname: string): { route: RouteInfo; params: Record<string, string> } | null {
  const all = (Object.values(ROUTES) as RouteInfo[]).filter((r) => !HIDDEN_ROUTE_KEYS.has(r.key));
  const ordered = [...all.filter((r) => !r.path.includes(":")), ...all.filter((r) => r.path.includes(":"))];
  for (const route of ordered) {
    const params = matchRoute(route.path, pathname);
    if (params) return { route, params };
  }
  return null;
}

/** Page title for the header; "Page not found" for unknown paths. */
export function titleForPath(pathname: string): string {
  return findRoute(pathname)?.route.title ?? "Page not found";
}

/** True when a sidebar entry should look active for the current pathname. */
export function isNavActive(item: NavItem, pathname: string): boolean {
  const current = findRoute(pathname)?.route.key;
  if (current === item.route) return true;
  // Layout-specific screens belong to "Saved layouts".
  return item.route === "savedLayouts" && ["suggest", "board", "analytics", "review"].includes(current ?? "");
}
