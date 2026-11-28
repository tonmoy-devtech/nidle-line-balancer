// Phase 4a — routing table, navigation and theme preference logic.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  findRoute,
  isNavActive,
  layoutPath,
  matchRoute,
  NAV_ITEMS,
  ROUTES,
  titleForPath,
  type RouteInfo,
} from "../navigation.ts";
import {
  parseStoredTheme,
  readStoredTheme,
  resolveTheme,
  THEME_STORAGE_KEY,
  toggleTheme,
  writeStoredTheme,
  type KeyValueStorage,
} from "../themePreference.ts";

const routes = Object.values(ROUTES) as RouteInfo[];

describe("Routes — the plan's screens", () => {
  it("has unique keys and unique paths", () => {
    assert.equal(new Set(routes.map((r) => r.key)).size, routes.length);
    assert.equal(new Set(routes.map((r) => r.path)).size, routes.length);
  });
  it("covers the required screens 1, 2, 5, 7, 11, 12, 13 as routes (3, 4, 6, 8, 9, 10 live inside them)", () => {
    assert.deepEqual(routes.map((r) => r.screen).filter((s) => s !== undefined).sort((a, b) => (a ?? 0) - (b ?? 0)), [1, 2, 5, 7, 11, 12, 13]);
  });
  it("only the shell pages are delivered in 4a; every other screen names its sub-phase", () => {
    assert.deepEqual(routes.filter((r) => r.phase === "4a").map((r) => r.key).sort(), ["engineCheck", "settings"]);
    for (const r of routes) assert.match(r.phase, /^4[a-f]$/);
  });
  it("every sidebar entry points to an existing route", () => {
    for (const item of NAV_ITEMS) assert.ok(ROUTES[item.route], item.route);
  });
});

describe("Route matching", () => {
  it("matches static and parameter routes", () => {
    assert.deepEqual(matchRoute("/layouts/:id/board", "/layouts/abc/board"), { id: "abc" });
    assert.deepEqual(matchRoute("/settings", "/settings"), {});
    assert.equal(matchRoute("/settings", "/settings/x"), null);
    assert.equal(matchRoute("/layouts/:id/board", "/layouts/abc/review"), null);
  });
  it("tolerates trailing slashes and decodes ids", () => {
    assert.deepEqual(matchRoute("/layouts/:id/board", "/layouts/a%20b/board/"), { id: "a b" });
  });
  it("rejects malformed percent-encoding instead of throwing", () => {
    assert.equal(matchRoute("/layouts/:id/board", "/layouts/%E0%A4%A/board"), null);
  });
  it("/layouts/new is the wizard, not a layout id called 'new'", () => {
    assert.equal(findRoute("/layouts/new")?.route.key, "newLayout");
    assert.equal(findRoute("/layouts")?.route.key, "savedLayouts");
  });
  it("finds every layout view with its id", () => {
    for (const view of ["suggest", "board", "analytics", "review"] as const) {
      const found = findRoute(layoutPath("LY-1", view));
      assert.equal(found?.route.key, view);
      assert.deepEqual(found?.params, { id: "LY-1" });
    }
  });
  it("layoutPath encodes unsafe ids", () => {
    assert.equal(layoutPath("a/b c", "board"), "/layouts/a%2Fb%20c/board");
    assert.equal(findRoute(layoutPath("a/b c", "board"))?.params.id, "a/b c");
  });
  it("titles come from the route table; unknown paths are 'Page not found'", () => {
    assert.equal(titleForPath("/"), "Dashboard");
    assert.equal(titleForPath("/layouts/x/analytics"), "KPI & workload analytics");
    assert.equal(titleForPath("/nope"), "Page not found");
  });
  it("layout screens highlight 'Saved layouts' in the sidebar", () => {
    const saved = NAV_ITEMS.find((i) => i.route === "savedLayouts");
    const dash = NAV_ITEMS.find((i) => i.route === "dashboard");
    assert.ok(saved && dash);
    assert.equal(isNavActive(saved, "/layouts/LY-1/board"), true);
    assert.equal(isNavActive(dash, "/layouts/LY-1/board"), false);
    assert.equal(isNavActive(dash, "/"), true);
  });
});

describe("Theme preference", () => {
  it("accepts only 'light' or 'dark' from storage", () => {
    for (const bad of [null, undefined, "", "DARK", "blue", 1, {}]) assert.equal(parseStoredTheme(bad), null);
    assert.equal(parseStoredTheme("dark"), "dark");
  });
  it("stored choice wins, otherwise the OS preference", () => {
    assert.equal(resolveTheme("light", true), "light");
    assert.equal(resolveTheme(null, true), "dark");
    assert.equal(resolveTheme("garbage", false), "light");
  });
  it("toggles", () => {
    assert.equal(toggleTheme("dark"), "light");
    assert.equal(toggleTheme("light"), "dark");
  });
  it("reads and writes through storage, and survives broken or missing storage", () => {
    const map = new Map<string, string>();
    const ok: KeyValueStorage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v) };
    assert.equal(writeStoredTheme(ok, "dark"), true);
    assert.equal(map.get(THEME_STORAGE_KEY), "dark");
    assert.equal(readStoredTheme(ok), "dark");
    const broken: KeyValueStorage = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("quota"); } };
    assert.equal(readStoredTheme(broken), null);
    assert.equal(writeStoredTheme(broken, "light"), false);
    assert.equal(readStoredTheme(null), null);
    assert.equal(writeStoredTheme(undefined, "light"), false);
  });
});

describe("Provisional rule catalog (Rules & settings page)", async () => {
  const { PROVISIONAL_RULE_CATALOG, describeDefaultRules } = await import("../provisionalRuleCatalog.ts");
  const { DEFAULT_PROVISIONAL_RULES } = await import("../../line-balancing/optimizer/provisionalRules.ts");
  it("describes every configurable rule exactly once", () => {
    assert.deepEqual(PROVISIONAL_RULE_CATALOG.map((r) => r.key).sort(), Object.keys(DEFAULT_PROVISIONAL_RULES).sort());
  });
  it("shows the optimizer's own default values (not values typed in the UI)", () => {
    const shown = Object.fromEntries(describeDefaultRules().map(({ rule, value }) => [rule.key, value]));
    assert.equal(shown.minSkillPerformance, "70 % of standard");
    assert.equal(shown.bestFitAllowedOutputLoss, "5 %");
    assert.equal(shown.maxOperationsPerWorkstation, String(DEFAULT_PROVISIONAL_RULES.maxOperationsPerWorkstation));
    assert.equal(shown.assemblyPartNames, DEFAULT_PROVISIONAL_RULES.assemblyPartNames.join(", "));
    assert.equal(shown.enforceTraining, "Enforced");
  });
});
