// ─── Pure layout edits (Phase 4b) ───────────────────────────────────────────
// Every board action is one of these functions: (layout, args) → EditResult.
// Contract (tested for every edit):
//   • the input layout is never mutated; nothing throws;
//   • numbers are stored exactly as given — no clamping or rounding. Out-of-range
//     values are accepted and reported by the engine; only values JSON cannot
//     store (NaN, ±Infinity, -0) are refused;
//   • impossible requests return { ok: false, code, reason };
//   • no silent cascades: every derived change is listed in `effects`.
// D9: when an operation enters or leaves a section that carries a Manual SMV,
// the typed value is kept, and a `manualSmvMembership` effect is returned so
// the document marks the section as needing confirmation.
// Spec: docs/phase-4/phase-4b-scope.md §8, D9 as approved.

import { DEFAULT_AVAILABLE_MINUTES } from "./lineBalancingConstants.ts";
import { isTechDetailKey, type TechDetailKey } from "./techDetails.ts";
import { canonicalJson } from "../../services/line-balancing/storage/canonicalJson.ts";
import type { LayoutInput, LayoutSettings, OpRef, PartInfo, TechnicalDetails, Workstation, WSGroup, WSMergeConfig } from "../../types/pre-production/lineBalancing.types.ts";
import type { OptimizationObjective } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { SectionKind } from "../../types/pre-production/lineBalancingUi.types.ts";

export type EditErrorCode =
  | "UNKNOWN_WORKSTATION"
  | "UNKNOWN_OPERATION"
  | "NOT_IN_SECTION"
  | "ALREADY_IN_SECTION"
  | "INVALID_NUMBER"
  | "INVALID_ARGUMENT"
  | "ALREADY_MERGED"
  | "NOT_MERGED"
  | "UNKNOWN_GROUP"
  | "ALREADY_GROUPED"
  | "EMPTY_SECTION"
  | "DIFFERENT_OB"
  | "WORKSTATION_MERGED";

export type EditEffect =
  | { kind: "note"; message: string }
  | { kind: "manualSmvMembership"; wsId: string; section: SectionKind; value: number; previousSeqs: number[]; currentSeqs: number[]; message: string }
  | { kind: "manualSmvSectionEmptied"; wsId: string; section: SectionKind; value: number; previousSeqs: number[]; message: string }
  | { kind: "manualSmvSet"; wsId: string; section: SectionKind; previousValue: number | null; value: number; message: string }
  /** Phase 4d-5 (D14): an AI Suggest alternative replaced the workstations; logged as `suggestApplied`. */
  | { kind: "suggestApplied"; objective: OptimizationObjective; label: string; message: string }
  /** Schema v3: an OB SMV edit; logged as `obSmvChanged` so the saved history shows it. */
  | { kind: "obSmvChanged"; seq: number; previousValue: number; value: number; message: string };

export type EditResult =
  | { ok: true; layout: LayoutInput; effects: EditEffect[] }
  | { ok: false; code: EditErrorCode; reason: string };

export type LayoutEdit =
  | { kind: "assignOperation"; seq: number; wsId: string }
  | { kind: "unassignOperation"; seq: number; wsId: string }
  | { kind: "moveOperation"; seq: number; fromWsId: string; toWsId: string }
  | { kind: "addSupport"; seq: number; wsId: string; supportMin: number; supportPcs: number }
  | { kind: "removeSupport"; seq: number; wsId: string }
  | { kind: "setSupportMinutes"; seq: number; wsId: string; minutes: number }
  | { kind: "setSupportPieces"; seq: number; wsId: string; pieces: number }
  | { kind: "setWorkstationSupportMinutes"; wsId: string; minutes: number }
  | { kind: "setAvailableMinutes"; wsId: string; minutes: number }
  | { kind: "setAssignedMinutes"; wsId: string; minutes: number | null }
  | { kind: "setManualSmv"; wsId: string; section: SectionKind; value: number }
  /** One OB operation's SMV (min/pc), edited from the Operations table. */
  | { kind: "setOperationSmv"; seq: number; smv: number }
  | { kind: "setOperator"; wsId: string; operator: string }
  | { kind: "setMachineType"; wsId: string; mcType: string }
  | { kind: "setDevice"; wsId: string; deviceId: string }
  | { kind: "addWorkstation"; mcType?: string }
  | { kind: "removeWorkstation"; wsId: string }
  | { kind: "renumberWorkstations"; order: string[] }
  | { kind: "mergeWorkstations"; wsIds: string[] }
  | { kind: "unmergeWorkstations"; wsId: string }
  | { kind: "groupOperations"; wsId: string; section: SectionKind; seqs: number[]; groupName?: string; part?: PartInfo | null }
  | { kind: "ungroupOperations"; wsId: string; section: SectionKind; gid: string }
  | { kind: "updateSettings"; patch: Partial<LayoutSettings> }
  /** Phase 4d-5 (D1): one technical-detail text; "" removes the field. */
  | { kind: "setTechDetail"; wsId: string; key: TechDetailKey; text: string }
  /** Phase 4d-5 (D13): apply an AI Suggest alternative (workstations, merges, support mode). */
  | { kind: "replaceLayout"; objective: OptimizationObjective; label: string; layout: LayoutInput }
  /** Phase 4d: several edits as ONE atomic, undoable step (all or nothing). */
  | { kind: "batch"; label: string; edits: LayoutEdit[] };

// ── helpers ─────────────────────────────────────────────────────────────────

const err = (code: EditErrorCode, reason: string): EditResult => ({ ok: false, code, reason });
const done = (layout: LayoutInput, effects: EditEffect[] = []): EditResult => ({ ok: true, layout, effects });

/** Finite and not -0 (JSON cannot store the others exactly). */
export const isStorableNumber = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && !Object.is(n, -0);
const badNumber = (what: string, n: unknown): EditResult =>
  err("INVALID_NUMBER", `${what} must be a finite number (got ${String(n)}). Nothing was changed.`);

const sectionLabel = (s: SectionKind) => (s === "assign" ? "assigned" : "support");
const refsOf = (ws: Workstation, s: SectionKind): OpRef[] => (s === "assign" ? ws.assignOps : ws.supportOps);
const groupsOf = (ws: Workstation, s: SectionKind): WSGroup[] => ws.groups[s];
const seqsOf = (refs: readonly OpRef[]): number[] => [...new Set(refs.map((r) => r.seq))].sort((a, b) => a - b);
const wsLabel = (ws: Workstation) => `WS${ws.no}`;

function withSection(ws: Workstation, s: SectionKind, refs: OpRef[], groups: WSGroup[] = groupsOf(ws, s)): Workstation {
  return s === "assign"
    ? { ...ws, assignOps: refs, groups: { ...ws.groups, assign: groups } }
    : { ...ws, supportOps: refs, groups: { ...ws.groups, support: groups } };
}

function replaceWs(layout: LayoutInput, ws: Workstation): LayoutInput {
  return { ...layout, workstations: layout.workstations.map((w) => (w.id === ws.id ? ws : w)) };
}

export type SectionManualSmv = { state: "none" } | { state: "set"; value: number } | { state: "inconsistent" };

/** The section's Manual SMV as the engine reads it (Q1: same value on every ref; 0 = none). */
export function sectionManualSmv(refs: readonly OpRef[]): SectionManualSmv {
  if (refs.length === 0) return { state: "none" };
  if (refs.every((r) => r.manualSmv === 0)) return { state: "none" };
  const first = refs[0]?.manualSmv as number;
  if (first > 0 && refs.every((r) => r.manualSmv === first)) return { state: "set", value: first };
  return { state: "inconsistent" };
}

/** manualSmv for a ref entering a section: the section's own value, so the section stays one value (Q1). */
function incomingManualSmv(target: readonly OpRef[], effects: EditEffect[], label: string): number {
  const m = sectionManualSmv(target);
  if (m.state === "set") return m.value;
  if (m.state === "inconsistent") {
    effects.push({ kind: "note", message: `${label} already has inconsistent M-SMV values (the engine ignores them); the new operation gets none.` });
  }
  return 0;
}

/**
 * D9: compares every section's membership before and after an edit. A section
 * that carried a Manual SMV and changed membership yields a review effect; a
 * section that disappeared yields "emptied" (the value has no operations left).
 */
export function manualSmvMembershipEffects(before: LayoutInput, after: LayoutInput): EditEffect[] {
  const effects: EditEffect[] = [];
  for (const ws of before.workstations) {
    const next = after.workstations.find((w) => w.id === ws.id);
    for (const section of ["assign", "support"] as const) {
      const m = sectionManualSmv(refsOf(ws, section));
      if (m.state !== "set") continue;
      const previousSeqs = seqsOf(refsOf(ws, section));
      const currentSeqs = next ? seqsOf(refsOf(next, section)) : [];
      if (previousSeqs.length === currentSeqs.length && previousSeqs.every((s, i) => s === currentSeqs[i])) continue;
      const label = `${wsLabel(ws)} ${sectionLabel(section)} section`;
      if (currentSeqs.length === 0) {
        effects.push({
          kind: "manualSmvSectionEmptied", wsId: ws.id, section, value: m.value, previousSeqs,
          message: next
            ? `${label} is now empty, so its M-SMV ${m.value} (for operations ${previousSeqs.join(", ")}) no longer applies to anything.`
            : `${wsLabel(ws)} was removed, so its ${sectionLabel(section)} M-SMV ${m.value} (for operations ${previousSeqs.join(", ")}) no longer applies.`,
        });
      } else {
        effects.push({
          kind: "manualSmvMembership", wsId: ws.id, section, value: m.value, previousSeqs, currentSeqs,
          message: `${label}: M-SMV ${m.value} was set for operations [${previousSeqs.join(", ")}] and now covers [${currentSeqs.join(", ")}]. The typed value is kept but needs your confirmation.`,
        });
      }
    }
  }
  return effects;
}

function findWs(layout: LayoutInput, wsId: string): Workstation | null {
  return layout.workstations.find((w) => w.id === wsId) ?? null;
}

const opExists = (layout: LayoutInput, seq: number) => layout.ob.some((o) => o.seq === seq);

/** Removes a seq from a section, and from its groups (listed as effects). */
function withoutSeq(ws: Workstation, s: SectionKind, seq: number, effects: EditEffect[]): Workstation {
  const refs = refsOf(ws, s).filter((r) => r.seq !== seq);
  const groups: WSGroup[] = [];
  for (const g of groupsOf(ws, s)) {
    if (!g.seqs.includes(seq)) {
      groups.push(g);
      continue;
    }
    const rest = g.seqs.filter((x) => x !== seq);
    const name = g.groupName ? `"${g.groupName}"` : g.gid;
    if (rest.length === 0) {
      effects.push({ kind: "note", message: `Group ${name} on ${wsLabel(ws)} had no operations left and was removed.` });
      continue;
    }
    effects.push({ kind: "note", message: `Operation ${seq} left group ${name} on ${wsLabel(ws)}${rest.length === 1 ? "; the group now holds one operation" : ""}.` });
    groups.push({ ...g, seqs: rest });
  }
  return withSection(ws, s, refs, groups);
}

// ── edits ───────────────────────────────────────────────────────────────────

export function assignOperation(layout: LayoutInput, a: { seq: number; wsId: string }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!opExists(layout, a.seq)) return err("UNKNOWN_OPERATION", `Operation ${a.seq} is not in the OB.`);
  if (ws.assignOps.some((r) => r.seq === a.seq)) return err("ALREADY_IN_SECTION", `Operation ${a.seq} is already assigned to ${wsLabel(ws)}.`);
  const effects: EditEffect[] = [];
  const others = layout.workstations.filter((w) => w.id !== ws.id && w.assignOps.some((r) => r.seq === a.seq));
  if (others.length > 0) {
    effects.push({ kind: "note", message: `Operation ${a.seq} is now split across ${[...others, ws].map(wsLabel).join(", ")}.` });
  }
  const manualSmv = incomingManualSmv(ws.assignOps, effects, `${wsLabel(ws)} assigned section`);
  const ref: OpRef = { seq: a.seq, manualSmv, groupId: null, supportPcs: 0, supportMin: 0 };
  const next = replaceWs(layout, withSection(ws, "assign", [...ws.assignOps, ref]));
  return done(next, [...effects, ...manualSmvMembershipEffects(layout, next)]);
}

export function unassignOperation(layout: LayoutInput, a: { seq: number; wsId: string }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!ws.assignOps.some((r) => r.seq === a.seq)) return err("NOT_IN_SECTION", `Operation ${a.seq} is not assigned to ${wsLabel(ws)}.`);
  const effects: EditEffect[] = [];
  const next = replaceWs(layout, withoutSeq(ws, "assign", a.seq, effects));
  if (!next.workstations.some((w) => w.assignOps.some((r) => r.seq === a.seq))) {
    effects.push({ kind: "note", message: `Operation ${a.seq} is now unassigned; the line cannot complete a garment until it is assigned again.` });
  }
  return done(next, [...effects, ...manualSmvMembershipEffects(layout, next)]);
}

export function moveOperation(layout: LayoutInput, a: { seq: number; fromWsId: string; toWsId: string }): EditResult {
  const from = findWs(layout, a.fromWsId);
  const to = findWs(layout, a.toWsId);
  if (!from) return err("UNKNOWN_WORKSTATION", `Workstation ${a.fromWsId} does not exist.`);
  if (!to) return err("UNKNOWN_WORKSTATION", `Workstation ${a.toWsId} does not exist.`);
  if (from.id === to.id) return err("INVALID_ARGUMENT", "Source and target workstation are the same.");
  const moving = from.assignOps.find((r) => r.seq === a.seq);
  if (!moving) return err("NOT_IN_SECTION", `Operation ${a.seq} is not assigned to ${wsLabel(from)}.`);
  if (to.assignOps.some((r) => r.seq === a.seq)) return err("ALREADY_IN_SECTION", `Operation ${a.seq} is already assigned to ${wsLabel(to)}.`);
  const effects: EditEffect[] = [];
  const afterFrom = replaceWs(layout, withoutSeq(from, "assign", a.seq, effects));
  const manualSmv = incomingManualSmv(to.assignOps, effects, `${wsLabel(to)} assigned section`);
  // The ref keeps its own fields; only its section-level values follow the target section.
  const ref: OpRef = { ...moving, manualSmv, groupId: null };
  const next = replaceWs(afterFrom, withSection(to, "assign", [...to.assignOps, ref]));
  return done(next, [...effects, ...manualSmvMembershipEffects(layout, next)]);
}

export function addSupport(layout: LayoutInput, a: { seq: number; wsId: string; supportMin: number; supportPcs: number }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!opExists(layout, a.seq)) return err("UNKNOWN_OPERATION", `Operation ${a.seq} is not in the OB.`);
  if (!isStorableNumber(a.supportMin)) return badNumber("Support minutes", a.supportMin);
  if (!isStorableNumber(a.supportPcs)) return badNumber("Support pieces", a.supportPcs);
  if (ws.supportOps.some((r) => r.seq === a.seq)) return err("ALREADY_IN_SECTION", `${wsLabel(ws)} already supports operation ${a.seq}.`);
  const effects: EditEffect[] = [];
  const manualSmv = incomingManualSmv(ws.supportOps, effects, `${wsLabel(ws)} support section`);
  const ref: OpRef = { seq: a.seq, manualSmv, groupId: null, supportPcs: a.supportPcs, supportMin: a.supportMin };
  const next = replaceWs(layout, withSection(ws, "support", [...ws.supportOps, ref]));
  return done(next, [...effects, ...manualSmvMembershipEffects(layout, next)]);
}

export function removeSupport(layout: LayoutInput, a: { seq: number; wsId: string }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!ws.supportOps.some((r) => r.seq === a.seq)) return err("NOT_IN_SECTION", `${wsLabel(ws)} does not support operation ${a.seq}.`);
  const effects: EditEffect[] = [];
  const next = replaceWs(layout, withoutSeq(ws, "support", a.seq, effects));
  return done(next, [...effects, ...manualSmvMembershipEffects(layout, next)]);
}

function setSupportRef(layout: LayoutInput, a: { seq: number; wsId: string }, field: "supportMin" | "supportPcs", value: number, what: string): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!isStorableNumber(value)) return badNumber(what, value);
  if (!ws.supportOps.some((r) => r.seq === a.seq)) return err("NOT_IN_SECTION", `${wsLabel(ws)} does not support operation ${a.seq}.`);
  const refs = ws.supportOps.map((r) => (r.seq === a.seq ? { ...r, [field]: value } : r));
  return done(replaceWs(layout, withSection(ws, "support", refs)));
}

export const setSupportMinutes = (layout: LayoutInput, a: { seq: number; wsId: string; minutes: number }): EditResult =>
  setSupportRef(layout, a, "supportMin", a.minutes, "Support minutes");

export const setSupportPieces = (layout: LayoutInput, a: { seq: number; wsId: string; pieces: number }): EditResult =>
  setSupportRef(layout, a, "supportPcs", a.pieces, "Support pieces");

function setWsField<K extends "supMin" | "avMin">(layout: LayoutInput, wsId: string, field: K, value: number, what: string): EditResult {
  const ws = findWs(layout, wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${wsId} does not exist.`);
  if (!isStorableNumber(value)) return badNumber(what, value);
  return done(replaceWs(layout, { ...ws, [field]: value }));
}

export const setWorkstationSupportMinutes = (layout: LayoutInput, a: { wsId: string; minutes: number }): EditResult =>
  setWsField(layout, a.wsId, "supMin", a.minutes, "Workstation support minutes");

export const setAvailableMinutes = (layout: LayoutInput, a: { wsId: string; minutes: number }): EditResult =>
  setWsField(layout, a.wsId, "avMin", a.minutes, "Available minutes");

/** Sets or clears (null = derived as Av − support) the explicit assigned minutes. */
export function setAssignedMinutes(layout: LayoutInput, a: { wsId: string; minutes: number | null }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (a.minutes !== null && !isStorableNumber(a.minutes)) return badNumber("Assigned minutes", a.minutes);
  return done(replaceWs(layout, { ...ws, assignMin: a.minutes }));
}

/** Q1: one section total, written to every ref of the section. Replaces a pending D9 value. */
export function setManualSmv(layout: LayoutInput, a: { wsId: string; section: SectionKind; value: number }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!isStorableNumber(a.value)) return badNumber("M-SMV", a.value);
  const refs = refsOf(ws, a.section);
  if (refs.length === 0) return err("EMPTY_SECTION", `${wsLabel(ws)} ${sectionLabel(a.section)} section has no operations, so it has no M-SMV.`);
  const before = sectionManualSmv(refs);
  const next = replaceWs(layout, withSection(ws, a.section, refs.map((r) => ({ ...r, manualSmv: a.value }))));
  return done(next, [{
    kind: "manualSmvSet", wsId: ws.id, section: a.section,
    previousValue: before.state === "set" ? before.value : null, value: a.value,
    message: `${wsLabel(ws)} ${sectionLabel(a.section)} M-SMV set to ${a.value}${a.value === 0 ? " (no override)" : ""} for operations [${seqsOf(refs).join(", ")}].`,
  }]);
}

/**
 * One OB operation's SMV, stored exactly as given (the engine reports an
 * invalid SMV). Workstation Manual SMV values are kept as typed; sections that
 * carry one over this operation are listed so the user can check them.
 */
export function setOperationSmv(layout: LayoutInput, a: { seq: number; smv: number }): EditResult {
  if (!isStorableNumber(a.smv)) return badNumber("SMV", a.smv);
  const op = layout.ob.find((o) => o.seq === a.seq);
  if (!op) return err("UNKNOWN_OPERATION", `Operation ${a.seq} is not in the OB.`);
  if (op.smv === a.smv) return err("INVALID_ARGUMENT", `Operation ${a.seq} SMV is already ${a.smv}.`);
  const effects: EditEffect[] = [
    { kind: "obSmvChanged", seq: a.seq, previousValue: op.smv, value: a.smv, message: `Operation ${a.seq} "${op.operation}" OB SMV changed from ${op.smv} to ${a.smv}.` },
    { kind: "note", message: `Operation ${a.seq} "${op.operation}" SMV changed from ${op.smv} to ${a.smv}. AI Suggest results computed before this change no longer apply.` },
  ];
  for (const ws of [...layout.workstations].sort((x, y) => x.no - y.no)) {
    for (const section of ["assign", "support"] as const) {
      const refs = refsOf(ws, section);
      const m = sectionManualSmv(refs);
      if (m.state === "set" && refs.some((r) => r.seq === a.seq)) {
        effects.push({ kind: "note", message: `${wsLabel(ws)} ${sectionLabel(section)} M-SMV ${m.value} is kept as typed; check it against the new section SMV.` });
      }
    }
  }
  const ob = layout.ob.map((o) => (o.seq === a.seq ? { ...o, smv: a.smv } : o));
  return done({ ...layout, ob }, effects);
}

function setWsText(layout: LayoutInput, wsId: string, field: "operator" | "mcType" | "deviceId", value: string): EditResult {
  const ws = findWs(layout, wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${wsId} does not exist.`);
  if (typeof value !== "string") return err("INVALID_ARGUMENT", `${field} must be text.`);
  return done(replaceWs(layout, { ...ws, [field]: value }));
}

export const setOperator = (layout: LayoutInput, a: { wsId: string; operator: string }) => setWsText(layout, a.wsId, "operator", a.operator);
export const setMachineType = (layout: LayoutInput, a: { wsId: string; mcType: string }) => setWsText(layout, a.wsId, "mcType", a.mcType);
export const setDevice = (layout: LayoutInput, a: { wsId: string; deviceId: string }) => setWsText(layout, a.wsId, "deviceId", a.deviceId);

/** Adds an empty workstation with the next free number; existing numbers are not changed. */
export function addWorkstation(layout: LayoutInput, a: { mcType?: string } = {}): EditResult {
  const ids = new Set(layout.workstations.map((w) => w.id));
  let k = layout.workstations.length + 1;
  while (ids.has(`ws-${k}`)) k++;
  const no = Math.max(0, ...layout.workstations.map((w) => w.no)) + 1;
  const ws: Workstation = {
    id: `ws-${k}`, no, mcType: a.mcType ?? "", operator: "", deviceId: "",
    avMin: DEFAULT_AVAILABLE_MINUTES, supMin: 0, assignOps: [], supportOps: [], groups: { assign: [], support: [] },
  };
  return done({ ...layout, workstations: [...layout.workstations, ws] }, [
    { kind: "note", message: `Added WS${no} (${ws.id}) with ${DEFAULT_AVAILABLE_MINUTES} available minutes.` },
  ]);
}

export function removeWorkstation(layout: LayoutInput, a: { wsId: string }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  // A merged workstation can't be removed: it must be unmerged first.
  const group = layout.mergeConfigs?.find((c) => c.wsIds.includes(ws.no));
  if (group) {
    const others = group.wsIds.filter((n) => n !== ws.no).map((n) => `WS${n}`).join(", ");
    return err("WORKSTATION_MERGED", `${wsLabel(ws)} is merged with ${others}, so it can't be removed. Unmerge it first, then remove it.`);
  }
  const effects: EditEffect[] = [];
  const next: LayoutInput = { ...layout, workstations: layout.workstations.filter((w) => w.id !== ws.id) };
  const orphaned = seqsOf(ws.assignOps).filter((seq) => !next.workstations.some((w) => w.assignOps.some((r) => r.seq === seq)));
  if (orphaned.length > 0) effects.push({ kind: "note", message: `Removing ${wsLabel(ws)} leaves operation${orphaned.length > 1 ? "s" : ""} ${orphaned.join(", ")} unassigned.` });
  if (ws.supportOps.length > 0) effects.push({ kind: "note", message: `The support ${wsLabel(ws)} gave to operation${ws.supportOps.length > 1 ? "s" : ""} ${seqsOf(ws.supportOps).join(", ")} is removed with it.` });
  return done(next, [...effects, ...manualSmvMembershipEffects(layout, next)]);
}

/** Explicit renumbering only: `order` lists every workstation id; numbers become 1..n. */
export function renumberWorkstations(layout: LayoutInput, a: { order: string[] }): EditResult {
  const ids = layout.workstations.map((w) => w.id);
  if (a.order.length !== ids.length || new Set(a.order).size !== ids.length || !a.order.every((id) => ids.includes(id))) {
    return err("INVALID_ARGUMENT", "The new order must list every workstation exactly once.");
  }
  const map = new Map<number, number>();
  const workstations = a.order.map((id, i) => {
    const ws = findWs(layout, id) as Workstation;
    map.set(ws.no, i + 1);
    return { ...ws, no: i + 1 };
  });
  const effects: EditEffect[] = [];
  const changed = [...map].filter(([from, to]) => from !== to);
  if (changed.length > 0) effects.push({ kind: "note", message: `Renumbered: ${changed.map(([f, t]) => `WS${f}→WS${t}`).join(", ")}.` });
  let next: LayoutInput = { ...layout, workstations };
  if (layout.mergeConfigs && layout.mergeConfigs.length > 0) {
    next = { ...next, mergeConfigs: layout.mergeConfigs.map((c) => ({ ...c, wsIds: c.wsIds.map((n) => map.get(n) ?? n) })) };
    if (changed.length > 0) effects.push({ kind: "note", message: "Merged groups were updated to the new workstation numbers." });
  }
  return done(next, effects);
}

export function mergeWorkstations(layout: LayoutInput, a: { wsIds: string[] }): EditResult {
  if (a.wsIds.length < 2 || new Set(a.wsIds).size !== a.wsIds.length) return err("INVALID_ARGUMENT", "Choose at least two different workstations to merge.");
  const members: Workstation[] = [];
  for (const id of a.wsIds) {
    const ws = findWs(layout, id);
    if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${id} does not exist.`);
    if (layout.mergeConfigs?.some((c) => c.wsIds.includes(ws.no))) return err("ALREADY_MERGED", `${wsLabel(ws)} is already in a merged group.`);
    members.push(ws);
  }
  const nos = members.map((w) => w.no).sort((x, y) => x - y);
  const avTotal = members.reduce((s, w) => s + w.avMin, 0);
  const next: LayoutInput = { ...layout, mergeConfigs: [...(layout.mergeConfigs ?? []), { id: null, wsIds: nos }] };
  return done(next, [{
    kind: "note",
    message: `Merged WS${nos.join(", WS")} into one operator position. Available minutes were not changed; they total ${avTotal} (one operator has 60).`,
  }]);
}

export function unmergeWorkstations(layout: LayoutInput, a: { wsId: string }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  const config = layout.mergeConfigs?.find((c) => c.wsIds.includes(ws.no));
  if (!config) return err("NOT_MERGED", `${wsLabel(ws)} is not in a merged group.`);
  const next: LayoutInput = { ...layout, mergeConfigs: (layout.mergeConfigs ?? []).filter((c) => c !== config) };
  return done(next, [{ kind: "note", message: `Unmerged WS${config.wsIds.join(", WS")}. Available minutes were not changed.` }]);
}

export function groupOperations(layout: LayoutInput, a: { wsId: string; section: SectionKind; seqs: number[]; groupName?: string; part?: PartInfo | null }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  const refs = refsOf(ws, a.section);
  if (a.seqs.length < 2 || new Set(a.seqs).size !== a.seqs.length) return err("INVALID_ARGUMENT", "Choose at least two different operations to group.");
  for (const seq of a.seqs) {
    const ref = refs.find((r) => r.seq === seq);
    if (!ref) return err("NOT_IN_SECTION", `Operation ${seq} is not in ${wsLabel(ws)} ${sectionLabel(a.section)} section.`);
    if (ref.groupId !== null || groupsOf(ws, a.section).some((g) => g.seqs.includes(seq))) return err("ALREADY_GROUPED", `Operation ${seq} is already in a group.`);
  }
  const gids = new Set([...ws.groups.assign, ...ws.groups.support].map((g) => g.gid));
  let k = 1;
  while (gids.has(`g-${k}`)) k++;
  const gid = `g-${k}`;
  // Optional fields are only present when given (no undefined keys; Phase 4d-4 adds `part`, already in schema v1).
  const group: WSGroup = {
    gid,
    seqs: [...a.seqs],
    ...(a.groupName === undefined ? {} : { groupName: a.groupName }),
    ...(a.part === undefined ? {} : { part: a.part === null ? null : { ...a.part } }),
  };
  const nextRefs = refs.map((r) => (a.seqs.includes(r.seq) ? { ...r, groupId: gid } : r));
  return done(replaceWs(layout, withSection(ws, a.section, nextRefs, [...groupsOf(ws, a.section), group])));
}

export function ungroupOperations(layout: LayoutInput, a: { wsId: string; section: SectionKind; gid: string }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!groupsOf(ws, a.section).some((g) => g.gid === a.gid)) return err("UNKNOWN_GROUP", `Group ${a.gid} is not on ${wsLabel(ws)} ${sectionLabel(a.section)} section.`);
  const refs = refsOf(ws, a.section).map((r) => (r.groupId === a.gid ? { ...r, groupId: null } : r));
  return done(replaceWs(layout, withSection(ws, a.section, refs, groupsOf(ws, a.section).filter((g) => g.gid !== a.gid))));
}

const SETTING_KEYS: readonly (keyof LayoutSettings)[] = ["plannedMP", "balanceTolerancePct", "targetEfficiencyPct", "targetOutputPerHour", "expectedNptPct", "supportMode"];

export function updateSettings(layout: LayoutInput, a: { patch: Partial<LayoutSettings> }): EditResult {
  const keys = Object.keys(a.patch) as (keyof LayoutSettings)[];
  const unknown = keys.filter((k) => !SETTING_KEYS.includes(k));
  if (unknown.length > 0) return err("INVALID_ARGUMENT", `Unknown setting(s): ${unknown.join(", ")}.`);
  const settings: LayoutSettings = { ...layout.settings };
  const effects: EditEffect[] = [];
  for (const key of keys) {
    const value = a.patch[key];
    if (value === undefined) return err("INVALID_ARGUMENT", `Setting ${key} has no value.`);
    if (key === "supportMode") {
      if (value !== "minutes" && value !== "pcs") return err("INVALID_ARGUMENT", "Support mode must be minutes or pcs.");
      if (value !== settings.supportMode) {
        effects.push({ kind: "note", message: `Support mode switched to ${value === "pcs" ? "pieces" : "minutes"}. Both the minutes and the pieces values are kept; the engine now reads the ${value === "pcs" ? "pieces" : "minutes"} values.` });
      }
      settings.supportMode = value;
    } else if (key === "targetOutputPerHour") {
      if (value !== null && !isStorableNumber(value)) return badNumber("Target output", value);
      settings.targetOutputPerHour = value as number | null;
    } else {
      if (!isStorableNumber(value)) return badNumber(key, value);
      settings[key] = value as number;
    }
  }
  return done({ ...layout, settings }, effects);
}

/**
 * Phase 4d-5 (D1): one technical-detail field, stored exactly as typed. An
 * empty text removes the field (G3), and an empty `techDetails` is removed,
 * so "not set" is always "absent". Calculations never read these values.
 */
export function setTechDetail(layout: LayoutInput, a: { wsId: string; key: TechDetailKey; text: string }): EditResult {
  const ws = findWs(layout, a.wsId);
  if (!ws) return err("UNKNOWN_WORKSTATION", `Workstation ${a.wsId} does not exist.`);
  if (!isTechDetailKey(a.key)) return err("INVALID_ARGUMENT", `Unknown technical detail "${String(a.key)}".`);
  if (typeof a.text !== "string") return err("INVALID_ARGUMENT", "A technical detail must be text.");
  const details: TechnicalDetails = { ...(ws.techDetails ?? {}) };
  if (a.text === "") delete details[a.key];
  else details[a.key] = a.text;
  const { techDetails: _previous, ...rest } = ws;
  const next: Workstation = Object.keys(details).length === 0 ? rest : { ...rest, techDetails: details };
  return done(replaceWs(layout, next));
}

/**
 * Phase 4d-5 (D13): replaces this layout's workstations and merged groups with
 * an AI Suggest alternative's, and sets support mode to minutes (4c D11: the
 * optimizer's layouts use minutes) and planned MP to the alternative's (H1,
 * reported as a note when it changes). The OB, the other settings, the
 * performance data and the available operators are kept exactly.
 * Refused when the alternative was computed for different operations.
 * Every discarded Manual SMV is reported (and logged as dropped); every other
 * loss (technical details, groups) is listed as a note.
 */
export function replaceLayout(layout: LayoutInput, a: { objective: OptimizationObjective; label: string; layout: LayoutInput }): EditResult {
  const source = a.layout;
  if (!source || !Array.isArray(source.workstations)) return err("INVALID_ARGUMENT", "The alternative has no layout.");
  if (canonicalJson(source.ob) !== canonicalJson(layout.ob)) {
    return err("DIFFERENT_OB", "This alternative was computed for different operations (OB) than this layout. Nothing was changed; run AI Suggest again.");
  }
  const effects: EditEffect[] = [];
  for (const ws of layout.workstations) {
    for (const section of ["assign", "support"] as const) {
      const m = sectionManualSmv(refsOf(ws, section));
      if (m.state !== "set") continue;
      const previousSeqs = seqsOf(refsOf(ws, section));
      effects.push({
        kind: "manualSmvSectionEmptied", wsId: ws.id, section, value: m.value, previousSeqs,
        message: `${wsLabel(ws)} was replaced by the AI Suggest layout, so its ${sectionLabel(section)} M-SMV ${m.value} (for operations ${previousSeqs.join(", ")}) no longer applies.`,
      });
    }
  }
  const withDetails = layout.workstations.filter((w) => w.techDetails !== undefined);
  if (withDetails.length > 0) {
    effects.push({ kind: "note", message: `Technical details of ${withDetails.map(wsLabel).join(", ")} are not carried over (they stay in undo history).` });
  }
  const groupCount = layout.workstations.reduce((n, w) => n + w.groups.assign.length + w.groups.support.length, 0);
  if (groupCount > 0) effects.push({ kind: "note", message: `${groupCount} operation group(s) are not carried over (they stay in undo history).` });
  if (layout.settings.supportMode !== "minutes") {
    effects.push({ kind: "note", message: "Support mode switched to minutes (AI Suggest layouts use minutes). The previous pieces values were part of the replaced workstations." });
  }
  // H1 (option B): a Min Manpower alternative can be computed with its own planned MP; apply it too, stated.
  const plannedMP = source.settings?.plannedMP ?? layout.settings.plannedMP;
  if (plannedMP !== layout.settings.plannedMP) {
    effects.push({ kind: "note", message: `Planned MP set to ${plannedMP} (was ${layout.settings.plannedMP}), as the alternative was computed with it.` });
  }
  const workstations: Workstation[] = structuredClone(source.workstations);
  const mergeConfigs: WSMergeConfig[] = structuredClone(source.mergeConfigs ?? []);
  const merged = mergeConfigs.filter((m) => m.wsIds.length > 1).length;
  const previousMerged = (layout.mergeConfigs ?? []).filter((m) => m.wsIds.length > 1).length;
  effects.push({
    kind: "suggestApplied",
    objective: a.objective,
    label: a.label,
    message: `Applied AI Suggest "${a.label}" (${a.objective}): ${layout.workstations.length} workstation(s) with ${previousMerged} merged group(s) replaced by ${workstations.length} workstation(s) with ${merged} merged group(s); support mode minutes.`,
  });
  return done({ ...layout, workstations, mergeConfigs, settings: { ...layout.settings, plannedMP, supportMode: "minutes" } }, effects);
}

/**
 * Applies `edits` in order to successive layouts. All or nothing: the first
 * refused edit refuses the whole batch and the input is returned untouched.
 * Effects (including D9 Manual SMV effects) are concatenated in order.
 */
export function applyBatch(layout: LayoutInput, a: { label: string; edits: readonly LayoutEdit[] }): EditResult {
  if (a.edits.length === 0) return err("INVALID_ARGUMENT", "Nothing to change.");
  let current = layout;
  const effects: EditEffect[] = [];
  for (const [i, edit] of a.edits.entries()) {
    const r = applyEdit(current, edit);
    if (!r.ok) {
      return a.edits.length === 1 ? r : err(r.code, `${a.label}: step ${i + 1} of ${a.edits.length} was refused, so nothing was changed. ${r.reason}`);
    }
    current = r.layout;
    effects.push(...r.effects);
  }
  return done(current, effects);
}

/** Dispatcher used by the document reducer. */
export function applyEdit(layout: LayoutInput, edit: LayoutEdit): EditResult {
  try {
    switch (edit.kind) {
      case "batch": return applyBatch(layout, edit);
      case "assignOperation": return assignOperation(layout, edit);
      case "unassignOperation": return unassignOperation(layout, edit);
      case "moveOperation": return moveOperation(layout, edit);
      case "addSupport": return addSupport(layout, edit);
      case "removeSupport": return removeSupport(layout, edit);
      case "setSupportMinutes": return setSupportMinutes(layout, edit);
      case "setSupportPieces": return setSupportPieces(layout, edit);
      case "setWorkstationSupportMinutes": return setWorkstationSupportMinutes(layout, edit);
      case "setAvailableMinutes": return setAvailableMinutes(layout, edit);
      case "setAssignedMinutes": return setAssignedMinutes(layout, edit);
      case "setManualSmv": return setManualSmv(layout, edit);
      case "setOperationSmv": return setOperationSmv(layout, edit);
      case "setOperator": return setOperator(layout, edit);
      case "setMachineType": return setMachineType(layout, edit);
      case "setDevice": return setDevice(layout, edit);
      case "addWorkstation": return addWorkstation(layout, edit);
      case "removeWorkstation": return removeWorkstation(layout, edit);
      case "renumberWorkstations": return renumberWorkstations(layout, edit);
      case "mergeWorkstations": return mergeWorkstations(layout, edit);
      case "unmergeWorkstations": return unmergeWorkstations(layout, edit);
      case "groupOperations": return groupOperations(layout, edit);
      case "ungroupOperations": return ungroupOperations(layout, edit);
      case "updateSettings": return updateSettings(layout, edit);
      case "setTechDetail": return setTechDetail(layout, edit);
      case "replaceLayout": return replaceLayout(layout, edit);
    }
  } catch (error) {
    return err("INVALID_ARGUMENT", `The edit could not be applied: ${error instanceof Error ? error.message : String(error)}`);
  }
}
