// ─── Placement rules (nidle-react NewLineLayout parity) ─────────────────────
// The rules the nidle-react layout editor enforces when an operation is added
// to a workstation, from the OB table (ASN WS / Sup WS) or a WS card
// ("+ assign operation" / "+ assign support op"):
//   R1  one workstation cannot hold the same operation as both assigned and
//       support (either direction);
//   R2  a machine operation (not a FREE / helper machine type) can only join a
//       workstation whose machine matches it. Applies to assigned and support
//       operations (as the OB-table path does);
//   R3  assigning an operation to a workstation with no machine type sets the
//       workstation machine type from the operation;
//   R4  the workstation machine type is locked while the workstation holds
//       operations, unless its machine is a FREE / helper type.
// Typed lists are atomic: one refused step refuses the whole list.
//
// The board applies these before dispatching (BoardInteraction.perform, drag
// previews, typed lists, Support drawer). The pure edits stay permissive for
// the engine, the optimizer and what-if, which report findings instead.

import { applyEdit, type LayoutEdit } from "../layoutEdits.ts";
import { FREE_TYPES } from "../lineBalancingConstants.ts";
import { normalizeMcType } from "../lineBalancingValidation.ts";
import type { LayoutInput, Workstation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { SectionKind } from "../../../types/pre-production/lineBalancingUi.types.ts";

export type PlacementCheck = { ok: true } | { ok: false; reason: string };
export type GuardedEdit = { ok: true; edit: LayoutEdit } | { ok: false; reason: string };

/** FREE_TYPES, master-data helper types, or no machine at all: may join any workstation. */
export function isFreeMachine(mcType: string | null | undefined, helperTypes: readonly string[]): boolean {
  const mc = normalizeMcType(mcType);
  return mc === "" || FREE_TYPES.has(mc) || helperTypes.some((h) => normalizeMcType(h) === mc);
}

/** The workstation machine as the engine reads it: its own, else the first machine operation assigned to it. */
export function workstationMachine(layout: LayoutInput, ws: Workstation, helperTypes: readonly string[]): string {
  const own = normalizeMcType(ws.mcType);
  if (own !== "") return own;
  const seqs = [...new Set(ws.assignOps.map((r) => r.seq))].sort((a, b) => a - b);
  for (const seq of seqs) {
    const mc = layout.ob.find((o) => o.seq === seq)?.mcType;
    if (!isFreeMachine(mc, helperTypes)) return normalizeMcType(mc);
  }
  return "";
}

/** R1 + R2 for adding operation `seq` to one section of `ws`. */
export function checkPlacement(layout: LayoutInput, ws: Workstation, seq: number, role: SectionKind, helperTypes: readonly string[]): PlacementCheck {
  const op = layout.ob.find((o) => o.seq === seq);
  const name = op ? ` (${op.operation})` : "";
  if (role === "assign" && ws.supportOps.some((r) => r.seq === seq)) {
    return { ok: false, reason: `Operation ${seq}${name} is already supported on WS${ws.no}. Cannot assign it on the same workstation.` };
  }
  if (role === "support" && ws.assignOps.some((r) => r.seq === seq)) {
    return { ok: false, reason: `Operation ${seq}${name} is already assigned on WS${ws.no}. Cannot support it on the same workstation.` };
  }
  if (op && !isFreeMachine(op.mcType, helperTypes)) {
    const wsMc = workstationMachine(layout, ws, helperTypes);
    const opMc = normalizeMcType(op.mcType);
    if (wsMc !== "" && wsMc !== opMc) {
      return { ok: false, reason: `M/C mismatch: WS${ws.no} is ${wsMc}, operation ${seq} needs ${opMc}.` };
    }
  }
  return { ok: true };
}

/** R4: the machine type can be changed only while the WS is empty or holds a FREE / helper machine. */
export function machineTypeLocked(ws: Workstation, helperTypes: readonly string[]): boolean {
  const hasOps = ws.assignOps.length > 0 || ws.supportOps.length > 0;
  return hasOps && !isFreeMachine(ws.mcType, helperTypes);
}

function flatten(edit: LayoutEdit): LayoutEdit[] {
  return edit.kind === "batch" ? edit.edits.flatMap(flatten) : [edit];
}

function stepCheck(layout: LayoutInput, step: LayoutEdit, helperTypes: readonly string[]): PlacementCheck {
  const ws = (id: string) => layout.workstations.find((w) => w.id === id);
  switch (step.kind) {
    case "assignOperation": {
      const w = ws(step.wsId);
      return w ? checkPlacement(layout, w, step.seq, "assign", helperTypes) : { ok: true };
    }
    case "moveOperation": {
      const w = ws(step.toWsId);
      return w ? checkPlacement(layout, w, step.seq, "assign", helperTypes) : { ok: true };
    }
    case "addSupport": {
      const w = ws(step.wsId);
      return w ? checkPlacement(layout, w, step.seq, "support", helperTypes) : { ok: true };
    }
    case "setMachineType": {
      const w = ws(step.wsId);
      if (w && machineTypeLocked(w, helperTypes) && normalizeMcType(step.mcType) !== normalizeMcType(w.mcType)) {
        return { ok: false, reason: `WS${w.no} machine type (${w.mcType}) is locked while it holds operations. Remove its operations first.` };
      }
      return { ok: true };
    }
    default:
      return { ok: true };
  }
}

/** R3: the machine-type fill that follows an assignment to a WS with no machine type. */
function machineFill(layout: LayoutInput, step: LayoutEdit): LayoutEdit | null {
  if (step.kind !== "assignOperation" && step.kind !== "moveOperation") return null;
  const wsId = step.kind === "assignOperation" ? step.wsId : step.toWsId;
  const ws = layout.workstations.find((w) => w.id === wsId);
  const mc = layout.ob.find((o) => o.seq === step.seq)?.mcType ?? "";
  if (!ws || normalizeMcType(ws.mcType) !== "" || mc.trim() === "") return null;
  return { kind: "setMachineType", wsId, mcType: mc };
}

/**
 * Checks every step of `edit` against the layout as it stands before that step
 * (so typed lists that unassign and re-assign are judged correctly) and adds
 * the R3 machine-type fills. Returns the edit to dispatch, or the first refusal.
 * A step the pure edit itself refuses is passed through unchanged, so the
 * reducer reports its own reason.
 */
export function applyPlacementRules(layout: LayoutInput, edit: LayoutEdit, helperTypes: readonly string[]): GuardedEdit {
  const out: LayoutEdit[] = [];
  let current = layout;
  let filled = false;
  for (const step of flatten(edit)) {
    const check = stepCheck(current, step, helperTypes);
    if (!check.ok) return check;
    const fill = machineFill(current, step);
    const r = applyEdit(current, step);
    if (!r.ok) return { ok: true, edit };
    current = r.layout;
    out.push(step);
    if (fill) {
      const f = applyEdit(current, fill);
      if (f.ok) {
        current = f.layout;
        out.push(fill);
        filled = true;
      }
    }
  }
  if (!filled) return { ok: true, edit };
  return { ok: true, edit: { kind: "batch", label: edit.kind === "batch" ? edit.label : "Assign operation", edits: out } };
}
