// ─── Workstation minute allocation (F2, F7–F11) ─────────────────────────────
// Turns one workstation's assign/support sections into per-operation minute
// allocations. This is the foundation every other metric is built on.
//
// Ported from v3 `newLineLayoutCalculations.ts` (wsSupportBudget,
// assignedAllocation, supportAllocation) with the approved corrections:
//   • M-SMV is a section total scaled from original OB SMVs (F2, rule Q1)
//   • support minutes given via ref.supportMin also reduce assign capacity (F7)

import { EPSILON, MINUTES_PER_HOUR } from "./lineBalancingConstants.ts";
import { scaleSectionSmv, styleSmv } from "./lineBalancingCalculations.ts";
import type {
  AssignedMinutesSource,
  MinuteCheck,
  OpRef,
  Role,
  SupportMode,
  Workstation,
} from "../../types/pre-production/lineBalancing.types.ts";
import {
  checkWorkstationMinutes,
  isFiniteNumber,
  nonNegativeOrNull,
  positiveOrNull,
  type WarningCollector,
} from "./lineBalancingValidation.ts";

/** An OB operation whose SMV passed validation (finite, > 0). */
export interface ValidOperation {
  seq: number;
  operation: string;
  mcType: string;
  smv: number;
}

export interface SectionItem {
  seq: number;
  ref: OpRef;
  /** Original OB SMV. */
  smv: number;
  /** OB SMV or the M-SMV-scaled value (min/pc). */
  effectiveSmv: number;
}

export interface SectionResolution {
  items: SectionItem[];
  /** The applied section M-SMV, or null when none / rejected. */
  manualSmv: number | null;
}

export interface RawAllocationEntry {
  seq: number;
  wsNo: number;
  role: Role;
  effectiveSmv: number;
  manualSmvApplied: boolean;
  allocatedMinutes: number;
  /** allocatedMinutes ÷ effectiveSmv (pcs/hr). */
  rate: number;
}

export interface WorkstationAllocation {
  ws: Workstation;
  /** Validated available minutes (0 when invalid). */
  avMin: number;
  supportBudget: number;
  /** Minutes distributed to the assign section (0 when the explicit value is invalid). */
  assignCapacity: number;
  /** Assigned minutes as entered (explicit) or derived (Av − support, never negative). */
  assignedMinutes: number;
  assignedMinutesSource: AssignedMinutesSource;
  /** Combined minute rule: Assigned + Support ≤ Available. */
  minuteCheck: MinuteCheck;
  assignManualSmv: number | null;
  supportManualSmv: number | null;
  entries: RawAllocationEntry[];
}

const sectionLabel = (role: Role): string => (role === "assign" ? "assigned" : "support");

/**
 * F2 — Resolves one section's refs into items with effective SMV.
 * M-SMV rules (approved Q1):
 *   • 0 on every ref → no override (v3 convention)
 *   • negative / non-finite → INVALID_MANUAL_SMV, ignored
 *   • refs disagree → INCONSISTENT_MANUAL_SMV, ignored
 *   • section SMV total is 0 → ZERO_SECTION_SMV, ignored
 *   • M > Σ section SMV → MANUAL_SMV_EXCEEDS_SECTION, ignored
 */
export function resolveSection(
  refs: readonly OpRef[],
  role: Role,
  wsNo: number,
  opIndex: ReadonlyMap<number, ValidOperation>,
  knownSeqs: ReadonlySet<number>,
  warnings: WarningCollector,
): SectionResolution {
  const label = sectionLabel(role);
  const seen = new Set<number>();
  const manualValues: number[] = [];
  const valid: { seq: number; ref: OpRef; smv: number }[] = [];

  // Audit fix P5: sequence order (stable) makes section sums order-independent.
  const ordered = [...refs].sort((a, b) => a.seq - b.seq || 0);
  for (const ref of ordered) {
    if (!knownSeqs.has(ref.seq)) {
      warnings.add("UNKNOWN_OPERATION_REF", "warning",
        `WS${wsNo} ${label} section references operation seq ${ref.seq}, which is not in the OB. It is ignored.`,
        { wsNo, seq: ref.seq });
      continue;
    }
    if (seen.has(ref.seq)) {
      warnings.add("DUPLICATE_OPERATION_REF", "warning",
        `Operation seq ${ref.seq} appears more than once in WS${wsNo} ${label} section. Only the first is used.`,
        { wsNo, seq: ref.seq });
      continue;
    }
    seen.add(ref.seq);
    manualValues.push(ref.manualSmv);
    const op = opIndex.get(ref.seq);
    if (op) valid.push({ seq: ref.seq, ref, smv: op.smv });
  }

  const manualSmv = resolveManualSmv(manualValues, valid.map((v) => v.smv), label, wsNo, warnings);
  const scaled = manualSmv === null ? null : scaleSectionSmv(valid.map((v) => v.smv), manualSmv);

  const items: SectionItem[] = valid.map((v, i) => ({
    seq: v.seq,
    ref: v.ref,
    smv: v.smv,
    effectiveSmv: scaled?.[i] ?? v.smv,
  }));

  return { items, manualSmv: scaled === null ? null : manualSmv };
}

function resolveManualSmv(
  values: readonly number[],
  sectionSmvs: readonly number[],
  label: string,
  wsNo: number,
  warnings: WarningCollector,
): number | null {
  if (values.length === 0) return null;

  if (values.some((v) => !isFiniteNumber(v) || v < 0)) {
    warnings.add("INVALID_MANUAL_SMV", "warning",
      `WS${wsNo} ${label} M-SMV is negative or not a number. OB SMV is used instead.`, { wsNo });
    return null;
  }

  const positives = values.filter((v) => v > 0);
  if (positives.length === 0) return null; // 0 = no override (v3 convention)

  const first = positives[0] as number;
  if (positives.length !== values.length || positives.some((v) => Math.abs(v - first) > EPSILON)) {
    warnings.add("INCONSISTENT_MANUAL_SMV", "warning",
      `WS${wsNo} ${label} operations carry different M-SMV values. M-SMV is a section total, so it is ignored until one value is set.`,
      { wsNo });
    return null;
  }

  const total = styleSmv(sectionSmvs);
  if (total <= 0) {
    warnings.add("ZERO_SECTION_SMV", "warning",
      `WS${wsNo} ${label} section has no valid OB SMV, so its M-SMV (${first}) cannot be distributed.`, { wsNo });
    return null;
  }
  if (first > total + EPSILON) {
    warnings.add("MANUAL_SMV_EXCEEDS_SECTION", "warning",
      `WS${wsNo} ${label} M-SMV (${first}) is greater than the section's OB SMV total (${total}). It is ignored.`,
      { wsNo });
    return null;
  }
  return first;
}

/**
 * F7–F10 — Allocates one workstation's available minutes.
 *   Support budget (F7): minutes mode → ws.supMin if > 0, else Σ ref.supportMin;
 *                        PCS mode → Σ supportPcs × effSMV.
 *   Assign capacity (F8) = max(0, Av − budget).
 *   Assigned allocation (F9) = capacity × effSMV_i ÷ Σ effSMV (assign section).
 *   Support allocation (F10): PCS → pcs × effSMV; minutes → budget × effSMV share
 *                             (or the ref's own supportMin when ws.supMin is 0).
 *   Rate (F11 contribution) = allocated ÷ effSMV.
 */
export function allocateWorkstation(
  ws: Workstation,
  mode: SupportMode,
  opIndex: ReadonlyMap<number, ValidOperation>,
  knownSeqs: ReadonlySet<number>,
  warnings: WarningCollector,
): WorkstationAllocation {
  const wsNo = ws.no;

  // Av ≤ 0 is reported by the combined minute check below (NO_AVAILABLE_MINUTES).
  const avMin = positiveOrNull(ws.avMin) ?? 0;
  if (avMin > MINUTES_PER_HOUR + EPSILON) {
    warnings.add("AVAILABLE_MINUTES_EXCEED_HOUR", "warning",
      `WS${wsNo} available minutes (${avMin}) exceed ${MINUTES_PER_HOUR} per hour for one position.`, { wsNo });
  }

  const assign = resolveSection(ws.assignOps, "assign", wsNo, opIndex, knownSeqs, warnings);
  const support = resolveSection(ws.supportOps, "support", wsNo, opIndex, knownSeqs, warnings);

  const assignSeqs = new Set(assign.items.map((i) => i.seq));
  for (const item of support.items) {
    if (assignSeqs.has(item.seq)) {
      warnings.add("ASSIGN_AND_SUPPORT_SAME_WS", "warning",
        `Operation seq ${item.seq} is both assigned and supported on WS${wsNo}.`, { wsNo, seq: item.seq });
    }
  }

  // ── F7 support budget + F10 per-op support minutes ──
  const supportMinutes: number[] = [];
  let supportBudget = 0;

  if (mode === "pcs") {
    for (const item of support.items) {
      const pcs = readSupportValue(item.ref.supportPcs, "supportPcs", wsNo, item.seq, warnings);
      const minutes = pcs * item.effectiveSmv;
      supportMinutes.push(minutes);
      supportBudget += minutes;
    }
  } else {
    const wsSupMin = readSupportValue(ws.supMin, "supMin", wsNo, undefined, warnings);
    if (wsSupMin > 0) {
      supportBudget = wsSupMin;
      const totalEff = support.items.reduce((s, i) => s + i.effectiveSmv, 0);
      for (const item of support.items) {
        supportMinutes.push(totalEff > 0 ? (wsSupMin * item.effectiveSmv) / totalEff : 0);
      }
      if (support.items.length === 0) {
        warnings.add("SUPPORT_MINUTES_UNUSED", "warning",
          `WS${wsNo} reserves ${wsSupMin} support minutes but has no support operation. Those minutes are idle.`,
          { wsNo });
      }
    } else {
      for (const item of support.items) {
        const minutes = readSupportValue(item.ref.supportMin, "supportMin", wsNo, item.seq, warnings);
        supportMinutes.push(minutes);
        supportBudget += minutes;
      }
    }
  }

  // ── F8 assigned minutes (explicit or derived) + combined minute rule ──
  // Explicit assigned minutes (e.g. a saved layout's `assignedMinutes`) are
  // used exactly as given. Otherwise v3's rule applies: Av − support.
  const explicit = ws.assignMin !== null && ws.assignMin !== undefined;
  const assignedMinutes = explicit ? (ws.assignMin as number) : Math.max(0, avMin - supportBudget);
  const minuteCheck = checkWorkstationMinutes(ws.avMin, assignedMinutes, supportBudget);
  reportMinuteCheck(wsNo, ws.avMin, assignedMinutes, supportBudget, minuteCheck, warnings);

  const assignCapacity = nonNegativeOrNull(assignedMinutes) ?? 0;
  const totalAssignEff = assign.items.reduce((s, i) => s + i.effectiveSmv, 0);

  if (minuteCheck.valid && assign.items.length === 0 && assignCapacity > EPSILON) {
    warnings.add("IDLE_ASSIGN_CAPACITY", "warning",
      `WS${wsNo} has ${assignCapacity} assign minutes but no assigned operation. Those minutes are idle.`, { wsNo });
  } else if (minuteCheck.valid && explicit && minuteCheck.idleMinutes > 0 && assign.items.length > 0) {
    warnings.add("IDLE_ASSIGN_CAPACITY", "warning",
      `WS${wsNo}: assigned ${assignedMinutes} + support ${supportBudget} leaves ${minuteCheck.idleMinutes} of ${ws.avMin} available minutes unallocated.`,
      { wsNo });
  }

  const entries: RawAllocationEntry[] = [];
  for (const item of assign.items) {
    const allocated = totalAssignEff > 0 ? (assignCapacity * item.effectiveSmv) / totalAssignEff : 0;
    entries.push(makeEntry(item, wsNo, "assign", assign.manualSmv !== null, allocated));
  }
  support.items.forEach((item, i) => {
    entries.push(makeEntry(item, wsNo, "support", support.manualSmv !== null, supportMinutes[i] ?? 0));
  });

  return {
    ws,
    avMin,
    supportBudget,
    assignCapacity,
    assignedMinutes,
    assignedMinutesSource: explicit ? "explicit" : "derived",
    minuteCheck,
    assignManualSmv: assign.manualSmv,
    supportManualSmv: support.manualSmv,
    entries,
  };
}

/** Turns a failed minute check into coded, structured errors (wsNo + excess minutes). */
function reportMinuteCheck(
  wsNo: number,
  available: number,
  assigned: number,
  support: number,
  check: MinuteCheck,
  warnings: WarningCollector,
): void {
  const excess = check.excessMinutes;
  const detail = `Available ${String(available)}, Assigned ${String(assigned)}, Support ${support} → total ${check.totalMinutes}`;
  for (const reason of check.reasons) {
    switch (reason) {
      case "NO_AVAILABLE_MINUTES":
        warnings.add("INVALID_AVAILABLE_MINUTES", "error",
          `WS${wsNo} available minutes (${String(available)}) must be greater than 0. ${detail}.`, { wsNo, excessMinutes: excess });
        break;
      case "INVALID_ASSIGNED_MINUTES":
        warnings.add("INVALID_ASSIGNED_MINUTES", "error",
          `WS${wsNo} assigned minutes (${String(assigned)}) must be a number ≥ 0.`, { wsNo });
        break;
      case "ASSIGNED_EXCEEDS_AVAILABLE":
        warnings.add("ASSIGNED_EXCEEDS_AVAILABLE", "error",
          `WS${wsNo} assigned minutes exceed available minutes. ${detail}.`, { wsNo, excessMinutes: excess });
        break;
      case "SUPPORT_EXCEEDS_AVAILABLE":
        warnings.add("SUPPORT_EXCEEDS_AVAILABLE", "error",
          `WS${wsNo} support minutes exceed available minutes. ${detail}.`, { wsNo, excessMinutes: excess });
        break;
      case "COMBINED_EXCEEDS_AVAILABLE":
        warnings.add("WORKSTATION_MINUTES_EXCEED_AVAILABLE", "error",
          `WS${wsNo} assigned + support minutes exceed available minutes by ${excess}. ${detail}.`,
          { wsNo, excessMinutes: excess });
        break;
    }
  }
}

function makeEntry(
  item: SectionItem,
  wsNo: number,
  role: Role,
  manualSmvApplied: boolean,
  allocatedMinutes: number,
): RawAllocationEntry {
  return {
    seq: item.seq,
    wsNo,
    role,
    effectiveSmv: item.effectiveSmv,
    manualSmvApplied,
    allocatedMinutes,
    rate: allocatedMinutes / item.effectiveSmv, // effectiveSmv > 0 is guaranteed by validation
  };
}

function readSupportValue(
  value: number,
  field: string,
  wsNo: number,
  seq: number | undefined,
  warnings: WarningCollector,
): number {
  const parsed = nonNegativeOrNull(value);
  if (parsed === null) {
    warnings.add("INVALID_SUPPORT_VALUE", "warning",
      `WS${wsNo}${seq === undefined ? "" : ` seq ${seq}`} ${field} (${String(value)}) is negative or not a number. 0 is used.`,
      seq === undefined ? { wsNo } : { wsNo, seq });
    return 0;
  }
  return parsed;
}
