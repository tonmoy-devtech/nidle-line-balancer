// ─── Workstation management helpers (Phase 4d-3) ────────────────────────────
// Build existing Phase 4b edits for board actions; dry-run removals; order
// helpers for explicit renumbering. No business rule or formula lives here.
import { applyEdit, type EditEffect, type LayoutEdit } from "../layoutEdits.ts";
import type { LayoutInput, LayoutSettings, Workstation } from "../../../types/pre-production/lineBalancing.types.ts";

/** E6: UI guard against typos (not a business rule). */
export const ADD_WS_MIN = 1;
export const ADD_WS_MAX = 50;

/** D7: "add N workstations" as one atomic batch (one undo step). */
export function addWorkstationsEdit(countText: string, mcType: string): { ok: true; edit: LayoutEdit; count: number } | { ok: false; error: string } {
  const t = countText.trim();
  const n = Number(t);
  if (t === "" || !Number.isInteger(n) || n < ADD_WS_MIN || n > ADD_WS_MAX) {
    return { ok: false, error: `Enter a whole number of workstations from ${ADD_WS_MIN} to ${ADD_WS_MAX}.` };
  }
  const one: LayoutEdit = mcType.trim() === "" ? { kind: "addWorkstation" } : { kind: "addWorkstation", mcType: mcType.trim() };
  return { ok: true, count: n, edit: n === 1 ? one : { kind: "batch", label: `Add ${n} workstations`, edits: Array.from({ length: n }, () => one) } };
}

export interface RemovalPreview {
  /** No operations, support or merge membership: removed without a dialog (E3). */
  simple: boolean;
  effects: EditEffect[];
  edit: LayoutEdit;
}

/** Dry-run of `removeWorkstation`: exactly the effects the real edit will report. */
export function removalPreview(layout: LayoutInput, wsId: string): { ok: true; value: RemovalPreview } | { ok: false; error: string } {
  const edit: LayoutEdit = { kind: "removeWorkstation", wsId };
  const r = applyEdit(layout, edit);
  if (!r.ok) return { ok: false, error: r.reason };
  const ws = layout.workstations.find((w) => w.id === wsId) as Workstation;
  const merged = (layout.mergeConfigs ?? []).some((c) => c.wsIds.includes(ws.no));
  const simple = ws.assignOps.length === 0 && ws.supportOps.length === 0 && !merged;
  return { ok: true, value: { simple, effects: r.effects, edit } };
}

/** Current WS ids in number order (the starting point of the Renumber drawer). */
export function currentOrder(layout: LayoutInput): string[] {
  return [...layout.workstations].sort((a, b) => a.no - b.no).map((w) => w.id);
}

/** Moves one entry up (-1) or down (+1); out-of-range moves return the same order. */
export function moveInOrder(order: readonly string[], index: number, delta: -1 | 1): string[] {
  const j = index + delta;
  if (index < 0 || index >= order.length || j < 0 || j >= order.length) return [...order];
  const next = [...order];
  [next[index], next[j]] = [next[j] as string, next[index] as string];
  return next;
}

/** "WS5 → WS3" lines for the entries whose number would change. */
export function renumberPreview(layout: LayoutInput, order: readonly string[]): { wsId: string; from: number; to: number }[] {
  return order
    .map((id, i) => ({ wsId: id, from: layout.workstations.find((w) => w.id === id)?.no ?? NaN, to: i + 1 }))
    .filter((x) => x.from !== x.to);
}

export type SupportUsage = "wsTotal" | "perOperationMinutes" | "perOperationPieces";

/**
 * Which typed support values the engine reads for this WS (approved F7):
 * pieces mode → per-operation pieces; minutes mode → the WS total when it is
 * > 0, otherwise per-operation minutes. A display of the rule's inputs; the
 * resulting minutes shown on the board are always the engine's.
 */
export function supportUsage(ws: Pick<Workstation, "supMin">, settings: Pick<LayoutSettings, "supportMode">): SupportUsage {
  if (settings.supportMode === "pcs") return "perOperationPieces";
  return ws.supMin > 0 ? "wsTotal" : "perOperationMinutes";
}
