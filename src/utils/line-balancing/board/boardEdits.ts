// ─── Board actions → layout edits (Phase 4d) ────────────────────────────────
// Turns drag-and-drop, keyboard moves, typed ASN / Sup lists and bulk actions
// into the existing pure edits (one `batch` when several are needed). Never
// creates or renumbers workstations (D8); never decides business rules.
import { applyEdit, type LayoutEdit } from "../layoutEdits.ts";
import { evaluateDocument } from "../evaluationContext.ts";
import type { LayoutEvaluation } from "../layoutEvaluation.ts";
import type { EngineWarning, LayoutInput } from "../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutDocument, SectionKind } from "../../../types/pre-production/lineBalancingUi.types.ts";

export type DragSource = { kind: "chip"; seq: number; fromWsId: string } | { kind: "op"; seq: number };

export type DropPlan =
  | { kind: "edit"; edit: LayoutEdit; description: string }
  | { kind: "chooseSource"; seq: number; fromWsIds: string[] }
  | { kind: "none"; reason: string };

const wsById = (layout: LayoutInput, id: string) => layout.workstations.find((w) => w.id === id) ?? null;
const assignedWs = (layout: LayoutInput, seq: number) => layout.workstations.filter((w) => w.assignOps.some((r) => r.seq === seq));

/**
 * D4: dropping moves; with `copy` (Ctrl / ⌘) it adds the op as a split.
 * An op dragged from the OB table that is split over several WS asks which
 * WS to move it from.
 */
export function planDrop(layout: LayoutInput, source: DragSource, targetWsId: string, copy: boolean): DropPlan {
  const target = wsById(layout, targetWsId);
  if (!target) return { kind: "none", reason: "That workstation no longer exists." };
  if (target.assignOps.some((r) => r.seq === source.seq)) return { kind: "none", reason: `Operation ${source.seq} is already on WS${target.no}.` };
  if (copy) return { kind: "edit", edit: { kind: "assignOperation", seq: source.seq, wsId: targetWsId }, description: `Add operation ${source.seq} to WS${target.no} as a split` };
  if (source.kind === "chip") {
    const from = wsById(layout, source.fromWsId);
    if (!from) return { kind: "none", reason: "The source workstation no longer exists." };
    return { kind: "edit", edit: { kind: "moveOperation", seq: source.seq, fromWsId: source.fromWsId, toWsId: targetWsId }, description: `Move operation ${source.seq} from WS${from.no} to WS${target.no}` };
  }
  const current = assignedWs(layout, source.seq);
  if (current.length === 0) return { kind: "edit", edit: { kind: "assignOperation", seq: source.seq, wsId: targetWsId }, description: `Assign operation ${source.seq} to WS${target.no}` };
  if (current.length === 1) {
    const from = current[0]!;
    return { kind: "edit", edit: { kind: "moveOperation", seq: source.seq, fromWsId: from.id, toWsId: targetWsId }, description: `Move operation ${source.seq} from WS${from.no} to WS${target.no}` };
  }
  return { kind: "chooseSource", seq: source.seq, fromWsIds: current.map((w) => w.id) };
}

export type ListParse = { ok: true; nos: number[] } | { ok: false; error: string };

/** "3, 4" → [3, 4]. Kept strict: invalid tokens and duplicates are errors, never dropped. */
export function parseWsList(text: string): ListParse {
  const t = text.trim();
  if (t === "") return { ok: true, nos: [] };
  const tokens = t.split(/[\s,;]+/).filter((x) => x !== "");
  const nos: number[] = [];
  for (const tok of tokens) {
    const n = Number(tok.replace(/^ws/i, ""));
    if (!Number.isInteger(n) || n < 1) return { ok: false, error: `"${tok}" is not a workstation number.` };
    if (nos.includes(n)) return { ok: false, error: `WS${n} is listed twice.` };
    nos.push(n);
  }
  return { ok: true, nos };
}

export type ListEdits = { ok: true; edit: LayoutEdit | null; description: string } | { ok: false; error: string };

/**
 * Typed ASN (assign) or Sup (support) WS list for one operation → a batch of
 * edits that turns the current list into the typed one. Unknown WS numbers
 * are refused (D8); nothing is created or renumbered.
 */
export function listEdits(layout: LayoutInput, seq: number, role: SectionKind, text: string): ListEdits {
  const parsed = parseWsList(text);
  if (!parsed.ok) return parsed;
  const byNo = new Map(layout.workstations.map((w) => [w.no, w]));
  const unknown = parsed.nos.filter((n) => !byNo.has(n));
  if (unknown.length > 0) {
    const valid = [...byNo.keys()].sort((a, b) => a - b);
    return { ok: false, error: `WS${unknown.join(", WS")} ${unknown.length === 1 ? "does" : "do"} not exist. Existing: ${valid.length > 0 ? valid.join(", ") : "none"}. Add workstations first; they are never created from this list.` };
  }
  const inRole = (w: LayoutInput["workstations"][number]) => (role === "assign" ? w.assignOps : w.supportOps).some((r) => r.seq === seq);
  const current = layout.workstations.filter(inRole).map((w) => w.no);
  const removeNos = current.filter((n) => !parsed.nos.includes(n)).sort((a, b) => a - b);
  const addNos = parsed.nos.filter((n) => !current.includes(n));
  const edits: LayoutEdit[] = [];
  for (const n of removeNos) {
    const wsId = (byNo.get(n) as { id: string }).id;
    edits.push(role === "assign" ? { kind: "unassignOperation", seq, wsId } : { kind: "removeSupport", seq, wsId });
  }
  for (const n of addNos) {
    const wsId = (byNo.get(n) as { id: string }).id;
    edits.push(role === "assign" ? { kind: "assignOperation", seq, wsId } : { kind: "addSupport", seq, wsId, supportMin: 0, supportPcs: 0 });
  }
  if (edits.length === 0) return { ok: true, edit: null, description: "No change." };
  const label = `${role === "assign" ? "ASN" : "Sup"} WS of operation ${seq}`;
  return { ok: true, edit: edits.length === 1 ? edits[0]! : { kind: "batch", label, edits }, description: `${label}: ${current.length ? current.join(", ") : "none"} → ${parsed.nos.length ? parsed.nos.join(", ") : "none"}` };
}

/** A chip selection is (WS, operation); an OB-table selection is the operation everywhere. */
export interface BoardSelection {
  chips: { wsId: string; seq: number }[];
  ops: number[];
}

export const EMPTY_SELECTION: BoardSelection = { chips: [], ops: [] };

export function selectionSize(s: BoardSelection): number {
  return s.chips.length + s.ops.length;
}

/** Unassign everything selected, as one atomic batch. */
export function bulkUnassign(layout: LayoutInput, s: BoardSelection): { ok: true; edit: LayoutEdit } | { ok: false; error: string } {
  const pairs = new Map<string, { wsId: string; seq: number }>();
  for (const c of s.chips) pairs.set(`${c.wsId}|${c.seq}`, c);
  for (const seq of s.ops) for (const w of assignedWs(layout, seq)) pairs.set(`${w.id}|${seq}`, { wsId: w.id, seq });
  if (pairs.size === 0) return { ok: false, error: "The selection has no assigned operations." };
  return { ok: true, edit: { kind: "batch", label: "Unassign selected", edits: [...pairs.values()].map((p) => ({ kind: "unassignOperation", seq: p.seq, wsId: p.wsId })) } };
}

/** Move everything selected to one WS, as one atomic batch. Split OB ops must be moved from their cards. */
export function bulkMove(layout: LayoutInput, s: BoardSelection, targetWsId: string): { ok: true; edit: LayoutEdit } | { ok: false; error: string } {
  const target = wsById(layout, targetWsId);
  if (!target) return { ok: false, error: "That workstation no longer exists." };
  const edits: LayoutEdit[] = [];
  for (const c of s.chips) {
    if (c.wsId === targetWsId) continue;
    edits.push({ kind: "moveOperation", seq: c.seq, fromWsId: c.wsId, toWsId: targetWsId });
  }
  for (const seq of s.ops) {
    const plan = planDrop(layout, { kind: "op", seq }, targetWsId, false);
    if (plan.kind === "chooseSource") return { ok: false, error: `Operation ${seq} is split over several workstations; move it from the WS card you mean.` };
    if (plan.kind === "none") return { ok: false, error: plan.reason };
    edits.push(plan.edit);
  }
  if (edits.length === 0) return { ok: false, error: `Everything selected is already on WS${target.no}.` };
  return { ok: true, edit: { kind: "batch", label: `Move selected to WS${target.no}`, edits } };
}

const key = (w: EngineWarning) => `${w.code}|${w.message}`;

export type DropPreview =
  | {
      ok: true;
      newErrors: EngineWarning[];
      resolvedErrors: EngineWarning[];
      /** Phase 4d-4: warning-severity findings the edit would add / remove. */
      newWarnings: EngineWarning[];
      resolvedWarnings: EngineWarning[];
      feasibleAfter: boolean;
      /** The trial evaluation (for loads and allocations shown in previews). */
      after: LayoutEvaluation;
    }
  | { ok: false; reason: string };

/**
 * D5: what the engine would report after a drop: errors that would appear
 * (and disappear) — judged by one trial evaluation, nothing computed here.
 */
export function previewEdit(doc: Pick<LayoutDocument, "layout" | "rules" | "context">, before: LayoutEvaluation, edit: LayoutEdit): DropPreview {
  const r = applyEdit(doc.layout, edit);
  if (!r.ok) return { ok: false, reason: r.reason };
  const after = evaluateDocument({ ...doc, layout: r.layout });
  const of = (e: LayoutEvaluation, severity: EngineWarning["severity"]) => [...e.metrics.warnings, ...e.constraints.warnings].filter((w) => w.severity === severity);
  const diff = (severity: EngineWarning["severity"]) => {
    const b = of(before, severity);
    const a = of(after, severity);
    const bk = new Set(b.map(key));
    const ak = new Set(a.map(key));
    return { added: a.filter((w) => !bk.has(key(w))), removed: b.filter((w) => !ak.has(key(w))) };
  };
  const errors = diff("error");
  const warnings = diff("warning");
  return {
    ok: true,
    newErrors: errors.added,
    resolvedErrors: errors.removed,
    newWarnings: warnings.added,
    resolvedWarnings: warnings.removed,
    feasibleAfter: after.feasible,
    after,
  };
}
