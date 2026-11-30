// ─── Saved layouts, dashboard and review view models (Phase 4f) ──────────────
// Rows come from the existing repository listing (through the document
// service) plus the engine's evaluation of each stored document — nothing is
// stored twice and no KPI is computed here. Search / filter / sort / paging and
// dashboard counts are plain list operations on those rows.
import { evaluateDocument } from "./evaluationContext.ts";
import { approvalBlockers, type BlockingIssue } from "./layoutReadiness.ts";
import { savedSuggestBlockers } from "./board/savedSuggest.ts";
import type { LayoutEvaluation } from "./layoutEvaluation.ts";
import type { ScanEntry } from "../../services/line-balancing/storage/layoutRepository.ts";
import type { LayoutDocument, LayoutStatus, LayoutSummary, RepositoryError, Result } from "../../types/pre-production/lineBalancingUi.types.ts";

export interface LayoutRow {
  summary: LayoutSummary;
  plannedMP: number;
  targetOutput: number | null;
  /** Engine values of the stored document (null when the engine gives none). */
  predictedOutput: number | null;
  feasible: boolean;
  approvedBy: string | null;
  approvedAt: string | null;
  /** True for the highest version number of its layout. */
  latest: boolean;
}

export interface LayoutListing {
  rows: LayoutRow[];
  problems: ScanEntry[];
  indexRepaired: string | null;
  /** Versions listed but not loadable now (e.g. changed in another tab). */
  failed: { versionId: string; message: string }[];
}

type MaybePromise<T> = T | Promise<T>;
export interface ListingSource {
  list(): MaybePromise<Result<{ summaries: LayoutSummary[]; problems: ScanEntry[]; indexRepaired: string | null }>>;
  get(versionId: string): MaybePromise<Result<{ doc: LayoutDocument }>>;
}

export function rowOf(doc: LayoutDocument, summary: LayoutSummary, evaluation: LayoutEvaluation = evaluateDocument(doc)): LayoutRow {
  return {
    summary,
    plannedMP: doc.layout.settings.plannedMP,
    targetOutput: doc.layout.settings.targetOutputPerHour,
    predictedOutput: evaluation.metrics.kpis.predictedOutput,
    feasible: evaluation.feasible,
    approvedBy: doc.approval?.by ?? null,
    approvedAt: doc.approval?.at ?? null,
    latest: false,
  };
}

/** Loads every readable version with its engine KPIs. Never throws; a failed listing is returned as the error. */
export async function loadLayoutListing(source: ListingSource): Promise<{ ok: true; value: LayoutListing } | { ok: false; error: RepositoryError }> {
  const listed = await source.list();
  if (!listed.ok) return listed;
  const rows: LayoutRow[] = [];
  const failed: LayoutListing["failed"] = [];
  for (const summary of listed.value.summaries) {
    const got = await source.get(summary.versionId);
    if (!got.ok) failed.push({ versionId: summary.versionId, message: got.error.message });
    else rows.push(rowOf(got.value.doc, summary));
  }
  const top = new Map<string, number>();
  for (const r of rows) top.set(r.summary.layoutId, Math.max(top.get(r.summary.layoutId) ?? 0, r.summary.versionNo));
  for (const r of rows) r.latest = top.get(r.summary.layoutId) === r.summary.versionNo;
  return { ok: true, value: { rows, problems: listed.value.problems, indexRepaired: listed.value.indexRepaired, failed } };
}

// ── table ───────────────────────────────────────────────────────────────────

export interface RowFilter {
  query: string;
  status: LayoutStatus | "all";
  styleId: string | "all";
  /** Version history: only the versions of one layout. */
  layoutId: string | null;
  showArchived: boolean;
}

export const DEFAULT_FILTER: RowFilter = { query: "", status: "all", styleId: "all", layoutId: null, showArchived: false };

/** URL query ⇄ filter (so dashboard links and reloads keep the filter). Unknown values fall back to defaults. */
export function filterFromParams(p: URLSearchParams): RowFilter {
  const status = p.get("status");
  return {
    query: p.get("q") ?? "",
    status: status === "draft" || status === "approved" ? status : "all",
    styleId: p.get("style") ?? "all",
    layoutId: p.get("layout"),
    showArchived: p.get("archived") === "1",
  };
}

export function filterToParams(f: RowFilter): URLSearchParams {
  const p = new URLSearchParams();
  if (f.query) p.set("q", f.query);
  if (f.status !== "all") p.set("status", f.status);
  if (f.styleId !== "all") p.set("style", f.styleId);
  if (f.layoutId) p.set("layout", f.layoutId);
  if (f.showArchived) p.set("archived", "1");
  return p;
}

export function filterRows(rows: readonly LayoutRow[], f: RowFilter): LayoutRow[] {
  const q = f.query.trim().toLowerCase();
  return rows.filter((r) => {
    const s = r.summary;
    if (f.layoutId !== null && s.layoutId !== f.layoutId) return false;
    if (!f.showArchived && s.archived && f.layoutId === null) return false;
    if (f.status !== "all" && s.status !== f.status) return false;
    if (f.styleId !== "all" && s.styleId !== f.styleId) return false;
    if (q && ![s.name, s.styleLabel, s.layoutId, s.versionId, s.lineId].some((v) => v.toLowerCase().includes(q))) return false;
    return true;
  });
}

export type SortKey = "name" | "style" | "version" | "status" | "plannedMP" | "predictedOutput" | "targetOutput" | "updatedAt";
export interface Sort { key: SortKey; dir: "asc" | "desc" }
export const DEFAULT_SORT: Sort = { key: "updatedAt", dir: "desc" };

const sortValue = (r: LayoutRow, key: SortKey): string | number | null => {
  switch (key) {
    case "name": return r.summary.name.toLowerCase();
    case "style": return r.summary.styleLabel.toLowerCase();
    case "version": return r.summary.versionNo;
    case "status": return r.summary.status;
    case "plannedMP": return r.plannedMP;
    case "predictedOutput": return r.predictedOutput;
    case "targetOutput": return r.targetOutput;
    case "updatedAt": return r.summary.updatedAt;
  }
};

/** Stable sort; empty values (null) always last; ties by layout then version. */
export function sortRows(rows: readonly LayoutRow[], sort: Sort): LayoutRow[] {
  const sign = sort.dir === "asc" ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = sortValue(a, sort.key);
    const y = sortValue(b, sort.key);
    if (x === null || y === null) {
      if (x !== y) return x === null ? 1 : -1;
    } else if (x !== y) {
      return (x < y ? -1 : 1) * sign;
    }
    return a.summary.layoutId.localeCompare(b.summary.layoutId) || a.summary.versionNo - b.summary.versionNo;
  });
}

export const PAGE_SIZE = 20;

export function pageOf<T>(items: readonly T[], page: number, size = PAGE_SIZE): { items: T[]; page: number; pages: number } {
  const pages = Math.max(1, Math.ceil(items.length / size));
  const p = Math.min(Math.max(1, page), pages);
  return { items: items.slice((p - 1) * size, p * size), page: p, pages };
}

/** Styles present in the listing (for the style filter). */
export const styleOptions = (rows: readonly LayoutRow[]): { id: string; label: string }[] =>
  [...new Map(rows.map((r) => [r.summary.styleId, r.summary.styleLabel])).entries()].map(([id, label]) => ({ id, label })).sort((a, b) => a.label.localeCompare(b.label));

// ── dashboard ───────────────────────────────────────────────────────────────

export interface DashboardStats {
  /** Distinct layouts (lineages) and stored versions. */
  layouts: number;
  versions: number;
  drafts: number;
  approved: number;
  archived: number;
  unreadable: number;
  recent: LayoutRow[];
  lastUpdated: string | null;
}

/** Counts over versions (drafts + approved = versions); archived versions are counted, not hidden. */
export function dashboardStats(listing: Pick<LayoutListing, "rows" | "problems">, recentCount = 5): DashboardStats {
  const rows = listing.rows;
  const recent = sortRows(rows, { key: "updatedAt", dir: "desc" }).slice(0, recentCount);
  return {
    layouts: new Set(rows.map((r) => r.summary.layoutId)).size,
    versions: rows.length,
    drafts: rows.filter((r) => r.summary.status === "draft").length,
    approved: rows.filter((r) => r.summary.status === "approved").length,
    archived: rows.filter((r) => r.summary.archived).length,
    unreadable: listing.problems.length,
    recent,
    lastUpdated: recent[0]?.summary.updatedAt ?? null,
  };
}

// ── review ──────────────────────────────────────────────────────────────────

export interface ReviewChecklist {
  /** Blocking: the service refuses approval while any exists (D9 reviews, infeasible). */
  blocking: BlockingIssue[];
  /** Must be saved first: the service approves the STORED draft at its revision. */
  unsaved: boolean;
  /** Non-blocking: settings the wizard rules would reject (shown, never corrected). */
  settingsNotes: string[];
  canApprove: boolean;
}

export function reviewChecklist(doc: LayoutDocument, evaluation: LayoutEvaluation, dirty: boolean): ReviewChecklist {
  const blocking = approvalBlockers(doc, evaluation).filter((b) => b.code !== "APPROVED");
  const settingsNotes = savedSuggestBlockers(doc).filter((m) => m.startsWith("Settings:"));
  return { blocking, unsaved: dirty, settingsNotes, canApprove: doc.status === "draft" && !dirty && blocking.length === 0 };
}
