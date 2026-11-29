// ─── Operator candidates (Phase 4d-4, D6 / D10, F1–F3) ──────────────────────
// Every candidate is judged by a TRIAL evaluation of the real assignment edit:
// the engine's new findings (compared with the current layout), the engine's
// predicted load and the engine's per-operation performance sources. Ranking
// = fewest NEW errors, then lower engine predicted load. No matching formula.
import { previewEdit, type DropPreview } from "./boardEdits.ts";
import type { LayoutEdit } from "../layoutEdits.ts";
import type { LayoutEvaluation } from "../layoutEvaluation.ts";
import type { EngineWarning, LayoutInput, PerformanceSource, Workstation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutDocument, OperatorSnapshot } from "../../../types/pre-production/lineBalancingUi.types.ts";

export type OperatorScope = "ws" | "group";

/** Merged-group members of a WS (by number), or null when it is standalone. */
export function mergedMembers(layout: LayoutInput, wsId: string): Workstation[] | null {
  const ws = layout.workstations.find((w) => w.id === wsId);
  if (!ws) return null;
  const cfg = (layout.mergeConfigs ?? []).find((c) => c.wsIds.includes(ws.no));
  if (!cfg) return null;
  const members = layout.workstations.filter((w) => cfg.wsIds.includes(w.no)).sort((a, b) => a.no - b.no);
  return members.length >= 2 ? members : null;
}

/** D10: the workstations an assignment affects — the whole merged group, or this WS only. */
export function scopeTargets(layout: LayoutInput, wsId: string, scope: OperatorScope): Workstation[] {
  const ws = layout.workstations.find((w) => w.id === wsId);
  if (!ws) return [];
  if (scope === "group") return mergedMembers(layout, wsId) ?? [ws];
  return [ws];
}

/** One atomic edit: a single setOperator, or a batch over the merged members. */
export function assignOperatorEdit(targets: readonly Workstation[], operatorId: string): LayoutEdit {
  const edits: LayoutEdit[] = targets.map((t) => ({ kind: "setOperator", wsId: t.id, operator: operatorId }));
  if (edits.length === 1) return edits[0] as LayoutEdit;
  const label = operatorId === "" ? `Remove the operator from WS${targets.map((t) => t.no).join(" + WS")}` : `Set operator ${operatorId} for WS${targets.map((t) => t.no).join(" + WS")}`;
  return { kind: "batch", label, edits };
}

export interface OperationPerformance {
  seq: number;
  operation: string;
  wsNo: number;
  /** Engine-resolved performance ratio for this operator on this operation. */
  performance: number;
  source: PerformanceSource;
  sampleCount: number;
}

export interface Candidate {
  operator: OperatorSnapshot;
  /** Already assigned to every target WS. */
  isCurrent: boolean;
  edit: LayoutEdit;
  /** Engine errors this assignment would ADD (vs. the current layout). */
  newErrors: EngineWarning[];
  newWarnings: EngineWarning[];
  /** Engine errors this assignment would remove (e.g. the previous operator's). */
  resolvedErrors: EngineWarning[];
  /** Engine predicted load of the target position (merged: the unit's F19 load). */
  predictedLoad: number | null;
  performance: OperationPerformance[];
  /** The trial could not run (edit refused). */
  refused: string | null;
}

function predictedLoadOf(after: LayoutEvaluation, targets: readonly Workstation[]): number | null {
  const first = targets[0];
  if (!first) return null;
  const unit = after.metrics.units.find((u) => u.wsNos.includes(first.no));
  if (unit?.kind === "merged") return unit.predictedLoad;
  return after.metrics.workstations.find((m) => m.id === first.id)?.predictedLoad ?? null;
}

function performanceOf(after: LayoutEvaluation, targets: readonly Workstation[], opName: Map<number, string>): OperationPerformance[] {
  const out: OperationPerformance[] = [];
  for (const t of targets) {
    const m = after.metrics.workstations.find((x) => x.id === t.id);
    for (const e of m?.entries ?? []) {
      if (e.role !== "assign") continue;
      out.push({ seq: e.seq, operation: opName.get(e.seq) ?? `seq ${e.seq}`, wsNo: t.no, performance: e.performance.performance, source: e.performance.source, sampleCount: e.performance.sampleCount });
    }
  }
  return out;
}

/** Trial-evaluates every operator of the layout's snapshot for the scope; ranked (D6). */
export function evaluateCandidates(doc: Pick<LayoutDocument, "layout" | "rules" | "context">, evaluation: LayoutEvaluation, wsId: string, scope: OperatorScope): Candidate[] {
  const targets = scopeTargets(doc.layout, wsId, scope);
  const opName = new Map(doc.layout.ob.map((o) => [o.seq, o.operation]));
  const list = doc.context.operators.map((operator): Candidate => {
    const edit = assignOperatorEdit(targets, operator.id);
    const isCurrent = targets.length > 0 && targets.every((t) => t.operator === operator.id);
    const p: DropPreview = previewEdit(doc, evaluation, edit);
    if (!p.ok) {
      return { operator, isCurrent, edit, newErrors: [], newWarnings: [], resolvedErrors: [], predictedLoad: null, performance: [], refused: p.reason };
    }
    return {
      operator,
      isCurrent,
      edit,
      newErrors: p.newErrors,
      newWarnings: p.newWarnings,
      resolvedErrors: p.resolvedErrors,
      predictedLoad: predictedLoadOf(p.after, targets),
      performance: performanceOf(p.after, targets, opName),
      refused: null,
    };
  });
  return rankCandidates(list);
}

/** Fewest NEW errors first, then lower engine predicted load (null last), then id. */
export function rankCandidates(list: readonly Candidate[]): Candidate[] {
  return [...list].sort((a, b) => {
    if ((a.refused === null) !== (b.refused === null)) return a.refused === null ? -1 : 1;
    if (a.newErrors.length !== b.newErrors.length) return a.newErrors.length - b.newErrors.length;
    if (a.predictedLoad !== b.predictedLoad) {
      if (a.predictedLoad === null) return 1;
      if (b.predictedLoad === null) return -1;
      return a.predictedLoad - b.predictedLoad;
    }
    return a.operator.id < b.operator.id ? -1 : a.operator.id > b.operator.id ? 1 : 0;
  });
}

/** F2: search + "present only". Never changes the list's order or the document. */
export function filterCandidates(list: readonly Candidate[], query: string, presentOnly: boolean): { shown: Candidate[]; hiddenAbsent: number } {
  const q = query.trim().toLowerCase();
  const matches = list.filter((c) => q === "" || `${c.operator.id} ${c.operator.name}`.toLowerCase().includes(q));
  const shown = presentOnly ? matches.filter((c) => c.operator.present || c.isCurrent) : matches;
  return { shown, hiddenAbsent: matches.length - shown.length };
}

/** Operator ids on the targets that are not in the layout's snapshot (e.g. imported data). */
export function unknownOperators(doc: Pick<LayoutDocument, "layout" | "context">, targets: readonly Workstation[]): string[] {
  const known = new Set(doc.context.operators.map((o) => o.id));
  return [...new Set(targets.map((t) => t.operator).filter((id) => id !== "" && !known.has(id)))];
}
