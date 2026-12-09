// ─── Layout metrics: the single source of truth ─────────────────────────────
// computeLayoutMetrics() is the ONE function the manual board, the "AI Suggest"
// optimizer, the control charts and the save payload must all read from.
// It never throws on user data, never rounds, and reports every problem as a
// coded warning.

import { allocateWorkstation, type ValidOperation, type WorkstationAllocation } from "./workstationAllocation.ts";
import {
  standardPaceOutput,
  allocatedManpower,
  balanceEfficiency,
  balancingLoss,
  controlLimits,
  controlStatus,
  lineEfficiency,
  manpowerGap,
  minimumManpower,
  pitchTime,
  plannedOutput,
  potentialOutput,
  predictedOutput,
  requiredManpower,
  styleSmv,
  taktTime,
  workloadFromRate,
} from "./lineBalancingCalculations.ts";
import { DEFAULT_EXPECTED_NPT_PCT, EPSILON, MAX_EXPECTED_NPT_PCT, MAX_PERFORMANCE, MIN_PERFORMANCE, MINUTES_PER_HOUR, PERCENT } from "./lineBalancingConstants.ts";
import { buildUnits, mergedGroupLoad, type UnitDefinition } from "./workstationMerge.ts";
import { buildPerformanceLookup, resolvePerformance } from "./operatorPerformance.ts";
import type {
  AllocationEntry,
  LayoutInput,
  LayoutKpis,
  LayoutMetrics,
  LayoutSettings,
  MinuteViolation,
  OperationMetrics,
  SupportMode,
  UnitMetrics,
  WorkstationMetrics,
} from "../../types/pre-production/lineBalancing.types.ts";
import {
  isPercentBelowHundred,
  isValidNptPct,
  isPositivePercentUpToHundred,
  normalizeOperator,
  positiveOrNull,
  WarningCollector,
} from "./lineBalancingValidation.ts";

interface ValidatedSettings {
  plannedMP: number | null;
  balanceTolerancePct: number | null;
  targetEfficiencyPct: number | null;
  targetOutputPerHour: number | null;
  expectedNptPct: number;
  supportMode: SupportMode;
}

function validateSettings(settings: LayoutSettings, warnings: WarningCollector): ValidatedSettings {
  const plannedMP = positiveOrNull(settings.plannedMP);
  if (plannedMP === null) {
    warnings.add("INVALID_PLANNED_MP", "warning",
      `Planned MP (${String(settings.plannedMP)}) must be greater than 0. CL, UCL/LCL and R.MAN cannot be calculated.`);
  }

  let balanceTolerancePct: number | null = settings.balanceTolerancePct;
  if (!isPercentBelowHundred(balanceTolerancePct)) {
    warnings.add("INVALID_TOLERANCE", "warning",
      `Balance Tolerance % (${String(settings.balanceTolerancePct)}) must be ≥ 0 and < 100. UCL/LCL cannot be calculated.`);
    balanceTolerancePct = null;
  }

  let targetEfficiencyPct: number | null = settings.targetEfficiencyPct;
  if (!isPositivePercentUpToHundred(targetEfficiencyPct)) {
    warnings.add("INVALID_EFFICIENCY", "warning",
      `Target Efficiency % (${String(settings.targetEfficiencyPct)}) must be > 0 and ≤ 100. Minimum MP and Planned Output cannot be calculated.`);
    targetEfficiencyPct = null;
  }

  let targetOutputPerHour: number | null = null;
  if (settings.targetOutputPerHour !== null && settings.targetOutputPerHour !== undefined) {
    targetOutputPerHour = positiveOrNull(settings.targetOutputPerHour);
    if (targetOutputPerHour === null) {
      warnings.add("INVALID_TARGET_OUTPUT", "warning",
        `Target output (${String(settings.targetOutputPerHour)}) must be greater than 0. Takt time and Minimum MP cannot be calculated.`);
    }
  }

  let expectedNptPct = settings.expectedNptPct;
  if (!isValidNptPct(expectedNptPct)) {
    warnings.add("INVALID_NPT", "warning",
      `Expected NPT % (${String(settings.expectedNptPct)}) must be between 0 and ${MAX_EXPECTED_NPT_PCT} %. The default ${DEFAULT_EXPECTED_NPT_PCT}% is used.`);
    expectedNptPct = DEFAULT_EXPECTED_NPT_PCT;
  }

  return {
    plannedMP,
    balanceTolerancePct,
    targetEfficiencyPct,
    targetOutputPerHour,
    expectedNptPct,
    supportMode: settings.supportMode === "pcs" ? "pcs" : "minutes",
  };
}

interface OperationAccumulator {
  assignedMinutes: number;
  supportMinutes: number;
  rate: number;
  predictedRate: number;
  assignedWs: Set<number>;
  supportWs: Set<number>;
  entryCount: number;
  /** At least one allocation sits on a WS that breaks the minute rule. */
  blocked: boolean;
}

/** Message text only: 2 decimals (0.00); the computed values stay unrounded. */
const fmt2 = (v: number | null | undefined): string => (v === null || v === undefined || !Number.isFinite(v) ? "—" : v.toFixed(2));

export function computeLayoutMetrics(input: LayoutInput): LayoutMetrics {
  const warnings = new WarningCollector();
  const settings = validateSettings(input.settings, warnings);

  // ── OB validation & F1 ────────────────────────────────────────────────────
  const knownSeqs = new Set<number>();
  const opIndex = new Map<number, ValidOperation>();
  const obInOrder = [];
  // Audit fix P5: process operations in sequence order (stable sort) so every
  // floating-point sum is accumulated in the same order whatever order the
  // API returns rows in — results are bit-identical, not just "close".
  for (const op of [...(input.ob ?? [])].sort(bySeq)) {
    if (knownSeqs.has(op.seq)) {
      warnings.add("DUPLICATE_SEQUENCE", "error",
        `Sequence ${op.seq} appears more than once in the OB. Only the first operation is used.`, { seq: op.seq });
      continue;
    }
    knownSeqs.add(op.seq);
    obInOrder.push(op);
    const smv = positiveOrNull(op.smv);
    if (smv === null) {
      warnings.add("INVALID_SMV", "error",
        `Operation seq ${op.seq} "${op.operation}" has an invalid SMV (${String(op.smv)}). It is excluded from all calculations.`,
        { seq: op.seq });
      continue;
    }
    opIndex.set(op.seq, { seq: op.seq, operation: op.operation, mcType: op.mcType, smv });
  }
  if (obInOrder.length === 0) {
    warnings.add("EMPTY_OB", "warning", "The operation breakdown is empty.");
  }
  const styleSmvValue = styleSmv([...opIndex.values()].map((o) => o.smv));

  // ── Units, allocations (F2, F7–F10) ──────────────────────────────────────
  // Audit fix P1: WS numbers are the identity used by merges, units and
  // allocations. Invalid or duplicate numbers would silently drop or
  // double-count operations, so they are rejected (first occurrence wins).
  const seenWsNos = new Set<number>();
  const workstations = [...(input.workstations ?? [])]
    .filter((ws) => {
      if (!Number.isInteger(ws.no) || ws.no <= 0) {
        warnings.add("INVALID_WORKSTATION_NUMBER", "error",
          `Workstation "${ws.id}" has an invalid number (${String(ws.no)}). It is excluded from all calculations.`);
        return false;
      }
      if (seenWsNos.has(ws.no)) {
        warnings.add("DUPLICATE_WORKSTATION_NUMBER", "error",
          `WS${ws.no} appears more than once (id "${ws.id}"). Only the first WS${ws.no} is used.`, { wsNo: ws.no });
        return false;
      }
      seenWsNos.add(ws.no);
      return true;
    })
    .sort((a, b) => a.no - b.no);
  const unitDefs = buildUnits(workstations, input.mergeConfigs ?? [], warnings);
  const unitByWs = new Map<number, UnitDefinition>();
  unitDefs.forEach((u) => u.wsNos.forEach((no) => unitByWs.set(no, u)));

  const allocations = new Map<number, WorkstationAllocation>();
  for (const ws of workstations) {
    allocations.set(ws.no, allocateWorkstation(ws, settings.supportMode, opIndex, knownSeqs, warnings));
  }

  // ── Unit operator (merged members share one operator) ─────────────────────
  const unitOperator = new Map<string, string | null>();
  for (const unit of unitDefs) {
    const names = unit.wsNos
      .map((no) => normalizeOperator(allocations.get(no)?.ws.operator))
      .filter((n): n is string => n !== null);
    const distinct = [...new Set(names)];
    if (unit.kind === "merged" && distinct.length > 1) {
      warnings.add("MERGED_OPERATOR_MISMATCH", "warning",
        `Merged group WS${unit.wsNos.join("+")} has different operators (${distinct.join(", ")}). "${distinct[0]}" is used.`,
        { wsNo: unit.wsNos[0] });
    }
    unitOperator.set(unit.id, distinct[0] ?? null);
  }

  // ── Combined minute rule per unit (Assigned + Support ≤ Available) ───────
  // Standalone WS: its own check. Merged group: every member must pass; since
  // each member's total ≤ its Av, the group total ≤ Σ member Av follows. If any
  // member fails, the whole group is invalid (the members share one
  // operator's time), and every allocation on it is excluded from dependent
  // KPIs. Nothing the user entered is modified.
  const minuteViolations: MinuteViolation[] = [];
  const unitMinuteValid = new Map<string, boolean>();
  const blockedWs = new Set<number>();
  for (const unit of unitDefs) {
    const members = unit.wsNos.map((no) => allocations.get(no) as WorkstationAllocation);
    const valid = members.every((m) => m.minuteCheck.valid);
    unitMinuteValid.set(unit.id, valid);
    for (const m of members) {
      if (!m.minuteCheck.valid) {
        minuteViolations.push({
          wsNo: m.ws.no,
          wsId: m.ws.id,
          unitId: unit.id,
          availableMinutes: m.ws.avMin,
          assignedMinutes: m.assignedMinutes,
          supportMinutes: m.supportBudget,
          totalMinutes: m.minuteCheck.totalMinutes,
          excessMinutes: m.minuteCheck.excessMinutes,
          reasons: m.minuteCheck.reasons,
        });
      }
      if (!valid && m.entries.length > 0) blockedWs.add(m.ws.no);
    }
  }

  // ── Performance (F27) & per-op accumulation (F11) ────────────────────────
  const lookup = buildPerformanceLookup(input.performance, warnings);
  const acc = new Map<number, OperationAccumulator>();
  const entriesByWs = new Map<number, AllocationEntry[]>();
  const clipNoted = new Set<string>();

  for (const ws of workstations) {
    const alloc = allocations.get(ws.no) as WorkstationAllocation;
    const unit = unitByWs.get(ws.no) as UnitDefinition;
    const operator = unitOperator.get(unit.id) ?? null;
    const entries: AllocationEntry[] = alloc.entries.map((e) => {
      const op = opIndex.get(e.seq) as ValidOperation;
      const performance = resolvePerformance(lookup, operator, e.seq, op.mcType);
      if (performance.clippedFrom !== undefined && operator !== null && !clipNoted.has(`${operator}\u0000${e.seq}`)) {
        clipNoted.add(`${operator}\u0000${e.seq}`);
        warnings.add("PERFORMANCE_CLIPPED", "info",
          `Operator "${operator}" on seq ${e.seq}: ${performance.source === "history" ? "IoT history" : "machine skill"} performance ` +
          `${performance.clippedFrom} is outside ${MIN_PERFORMANCE}–${MAX_PERFORMANCE}; ${performance.performance} is used.`,
          { seq: e.seq, wsNo: ws.no, operatorId: operator });
      }
      const entry: AllocationEntry = { ...e, performance, predictedRate: e.rate * performance.performance };

      const a = acc.get(e.seq) ?? {
        assignedMinutes: 0, supportMinutes: 0, rate: 0, predictedRate: 0,
        assignedWs: new Set<number>(), supportWs: new Set<number>(), entryCount: 0, blocked: false,
      };
      if (blockedWs.has(e.wsNo)) a.blocked = true;
      if (e.role === "assign") {
        a.assignedMinutes += e.allocatedMinutes;
        a.assignedWs.add(e.wsNo);
      } else {
        a.supportMinutes += e.allocatedMinutes;
        a.supportWs.add(e.wsNo);
      }
      a.rate += e.rate;
      a.predictedRate += entry.predictedRate;
      a.entryCount += 1;
      acc.set(e.seq, a);
      return entry;
    });
    entriesByWs.set(ws.no, entries);
  }

  // ── Targets (F3–F6) ───────────────────────────────────────────────────────
  const cl = settings.plannedMP === null ? null : pitchTime(styleSmvValue, settings.plannedMP);
  const limits = settings.balanceTolerancePct === null ? null : controlLimits(cl, settings.balanceTolerancePct);

  // ── Operation metrics (F11–F15, F28) ─────────────────────────────────────
  const operations: OperationMetrics[] = obInOrder.map((op) => {
    const valid = opIndex.get(op.seq);
    const a = acc.get(op.seq);
    if (!valid) {
      return emptyOperation(op.seq, op.operation, op.mcType);
    }
    const allocated = (a?.assignedMinutes ?? 0) + (a?.supportMinutes ?? 0);
    // An op with ANY allocation on a WS that breaks the minute rule gets no
    // flow metrics: its rate would include minutes that do not exist.
    const blocked = a?.blocked ?? false;
    const rate = !blocked && a && a.rate > 0 ? a.rate : null;
    const predictedRate = !blocked && a && a.predictedRate > 0 ? a.predictedRate : null;
    const workload = workloadFromRate(rate);

    if (blocked) {
      warnings.add("INVALID_ALLOCATION", "error",
        `Operation seq ${op.seq} "${op.operation}" is on a workstation that breaks the minute rule (Assigned + Support ≤ Available). Its rate, workload and A.MAN are not calculated.`,
        { seq: op.seq });
    } else if (!a || a.entryCount === 0) {
      warnings.add("UNASSIGNED_OPERATION", "error",
        `Operation seq ${op.seq} "${op.operation}" is not assigned to any workstation.`, { seq: op.seq });
    } else if (rate === null) {
      warnings.add("ZERO_ALLOCATION", "error",
        `Operation seq ${op.seq} "${op.operation}" is placed on a workstation but receives 0 minutes.`, { seq: op.seq });
    } else if (a.assignedWs.size === 0) {
      warnings.add("SUPPORT_ONLY_OPERATION", "info",
        `Operation seq ${op.seq} "${op.operation}" is done only through support minutes.`, { seq: op.seq });
    }

    const status = controlStatus(workload, limits);
    if (status === "over") {
      warnings.add("OVER_UCL", "warning",
        `Operation seq ${op.seq} "${op.operation}" workload ${fmt2(workload)} min is above UCL ${fmt2(limits?.ucl)} min.`, { seq: op.seq });
    } else if (status === "under") {
      warnings.add("UNDER_LCL", "info",
        `Operation seq ${op.seq} "${op.operation}" workload ${fmt2(workload)} min is below LCL ${fmt2(limits?.lcl)} min.`, { seq: op.seq });
    }

    const aMan = blocked ? null : allocatedManpower(allocated);
    const rMan = requiredManpower(valid.smv, cl);
    return {
      seq: op.seq,
      operation: op.operation,
      mcType: op.mcType,
      smv: valid.smv,
      assignedWsNos: a ? [...a.assignedWs].sort((x, y) => x - y) : [],
      supportWsNos: a ? [...a.supportWs].sort((x, y) => x - y) : [],
      assignedMinutes: a?.assignedMinutes ?? 0,
      supportMinutes: a?.supportMinutes ?? 0,
      allocatedMinutes: allocated,
      rate,
      workload,
      effectiveWorkContent: rate === null ? valid.smv : allocated / rate,
      allocationValid: !blocked,
      aMan,
      rMan,
      manpowerGap: aMan === null ? null : manpowerGap(aMan, rMan),
      predictedRate,
      predictedWorkload: workloadFromRate(predictedRate),
      controlStatus: status,
    };
  });
  const opMetricsBySeq = new Map(operations.map((o) => [o.seq, o]));

  // ── Workstation loads (F18) ───────────────────────────────────────────────
  const wsMetrics: WorkstationMetrics[] = workstations.map((ws) => {
    const alloc = allocations.get(ws.no) as WorkstationAllocation;
    const unit = unitByWs.get(ws.no) as UnitDefinition;
    const entries = entriesByWs.get(ws.no) ?? [];
    const blocked = blockedWs.has(ws.no);
    const load = blocked ? null : weightedLoad(entries, alloc.avMin, (seq) => opMetricsBySeq.get(seq)?.workload ?? null);
    const predictedLoad = blocked
      ? null
      : weightedLoad(entries, alloc.avMin, (seq) => opMetricsBySeq.get(seq)?.predictedWorkload ?? null);
    return {
      id: ws.id,
      no: ws.no,
      mcType: ws.mcType,
      operator: unitOperator.get(unit.id) ?? null,
      unitId: unit.id,
      avMin: alloc.avMin,
      supportBudget: alloc.supportBudget,
      assignCapacity: alloc.assignCapacity,
      assignedMinutes: alloc.assignedMinutes,
      assignedMinutesSource: alloc.assignedMinutesSource,
      minuteCheck: alloc.minuteCheck,
      assignManualSmv: alloc.assignManualSmv,
      supportManualSmv: alloc.supportManualSmv,
      entries,
      load,
      predictedLoad,
      // Merged members are judged as one unit (see units[]), not individually.
      controlStatus: unit.kind === "standalone" ? controlStatus(load, limits) : null,
    };
  });
  const wsByNo = new Map(wsMetrics.map((w) => [w.no, w]));

  // ── Units: positions, loads (F16, F19) ────────────────────────────────────
  const units: UnitMetrics[] = unitDefs.map((u) => {
    const members = u.wsNos.map((no) => wsByNo.get(no) as WorkstationMetrics);
    const availableMinutes = members.reduce((s, m) => s + m.avMin, 0);
    const active = members.some((m) => m.entries.length > 0);
    // Audit fix P4: an empty member of an active merged group still holds part
    // of the operator's hour. Those minutes are idle and must be visible.
    if (u.kind === "merged" && active) {
      for (const m of members) {
        if (m.entries.length === 0 && m.avMin > EPSILON) {
          warnings.add("IDLE_ASSIGN_CAPACITY", "warning",
            `WS${m.no} in merged group WS${u.wsNos.join("+")} holds ${m.avMin} minutes but has no operation. Those minutes are idle.`,
            { wsNo: m.no });
        }
      }
    }
    if (u.kind === "merged" && Math.abs(availableMinutes - MINUTES_PER_HOUR) > EPSILON) {
      warnings.add("MERGED_AV_NOT_60", "warning",
        `Merged group WS${u.wsNos.join("+")} has ${availableMinutes} available minutes in total; one operator provides ${MINUTES_PER_HOUR}.`,
        { wsNo: u.wsNos[0] });
    }
    // A unit's load is only defined when every member with operations has one.
    const minuteValid = unitMinuteValid.get(u.id) ?? true;
    const complete = (pick: (m: WorkstationMetrics) => number | null) =>
      minuteValid && members.every((m) => m.entries.length === 0 || pick(m) !== null);
    const load = !complete((m) => m.load)
      ? null
      : u.kind === "merged"
        ? mergedGroupLoad(members.map((m) => ({ load: m.load, avMin: m.avMin })))
        : (members[0]?.load ?? null);
    const predictedLoad = !complete((m) => m.predictedLoad)
      ? null
      : u.kind === "merged"
        ? mergedGroupLoad(members.map((m) => ({ load: m.predictedLoad, avMin: m.avMin })))
        : (members[0]?.predictedLoad ?? null);
    return {
      id: u.id,
      kind: u.kind,
      wsNos: u.wsNos,
      operator: unitOperator.get(u.id) ?? null,
      availableMinutes,
      positions: availableMinutes / MINUTES_PER_HOUR,
      active,
      minuteValid,
      load,
      predictedLoad,
      controlStatus: controlStatus(load, limits),
    };
  });

  // ── Manpower & operators (F16, F17, availability) ─────────────────────────
  const activeUnits = units.filter((u) => u.active);
  const layoutMP = activeUnits.reduce((s, u) => s + u.positions, 0);
  const layoutPeople = activeUnits.reduce((s, u) => s + (u.kind === "merged" ? 1 : Math.max(1, Math.ceil(u.positions - EPSILON))), 0);
  const available = input.availableOperatorIds ? new Set(input.availableOperatorIds.map((id) => id.trim())) : null;
  const operatorUnits = new Map<string, string[]>();
  let unstaffedPositions = 0;
  for (const u of activeUnits) {
    if (u.operator === null) {
      unstaffedPositions += 1;
      warnings.add("UNSTAFFED_POSITION", "info",
        `WS${u.wsNos.join("+")} has operations but no operator.`, { wsNo: u.wsNos[0] });
      continue;
    }
    operatorUnits.set(u.operator, [...(operatorUnits.get(u.operator) ?? []), u.wsNos.join("+")]);
    if (available && !available.has(u.operator)) {
      warnings.add("OPERATOR_UNAVAILABLE", "error",
        `Operator "${u.operator}" on WS${u.wsNos.join("+")} is not available.`,
        { wsNo: u.wsNos[0], operatorId: u.operator });
    }
  }
  for (const [operator, places] of operatorUnits) {
    if (places.length > 1) {
      warnings.add("DUPLICATE_OPERATOR", "error",
        `Operator "${operator}" is assigned to more than one position (WS${places.join(", WS")}).`, { operatorId: operator });
    }
  }

  // ── Bottleneck, outputs, efficiencies (F20–F26, F28–F29) ──────────────────
  const validOps = operations.filter((o) => o.smv !== null);
  const bottleneck = maxOrNull(validOps.map((o) => o.workload));
  const predictedBottleneck = maxOrNull(validOps.map((o) => o.predictedWorkload));
  const bottleneckSeqs = bottleneck === null
    ? []
    : validOps.filter((o) => o.workload !== null && Math.abs(o.workload - bottleneck) <= EPSILON).map((o) => o.seq);

  const effectiveStyleSmv = validOps.reduce((s, o) => s + (o.effectiveWorkContent ?? 0), 0);
  const potential = potentialOutput(layoutMP, effectiveStyleSmv);
  const actual = standardPaceOutput(bottleneck);
  const loss = balancingLoss(potential, actual);
  const planned = settings.targetEfficiencyPct === null ? null : plannedOutput(actual, settings.targetEfficiencyPct);
  const predicted = predictedOutput(predictedBottleneck, settings.expectedNptPct);

  if (settings.plannedMP !== null && layoutMP > 0 && settings.plannedMP > layoutMP + EPSILON) {
    warnings.add("UNUSED_PLANNED_MP", "info",
      `Planned MP is ${settings.plannedMP} but the layout uses ${layoutMP} positions.`);
  }
  if (settings.plannedMP !== null && Math.max(layoutMP, layoutPeople) > settings.plannedMP + EPSILON) {
    warnings.add("LAYOUT_MP_EXCEEDS_PLANNED", "warning",
      `The layout needs more manpower than planned: Layout MP ${+layoutMP.toFixed(4)} positions / ${layoutPeople} people, Planned MP ${settings.plannedMP}.`);
  }

  const balanceEffPct = balanceEfficiency(potential, actual);
  const plannedLineEffPct = lineEfficiency(planned, styleSmvValue, layoutMP);
  const predictedLineEffPct = lineEfficiency(predicted, styleSmvValue, layoutMP);
  for (const [label, value] of [
    ["Balance efficiency", balanceEffPct],
    ["Planned line efficiency", plannedLineEffPct],
    ["Predicted line efficiency", predictedLineEffPct],
  ] as const) {
    if (value !== null && value > PERCENT + EPSILON) {
      warnings.add("EFFICIENCY_ABOVE_100", "warning",
        `${label} is ${value.toFixed(2)} %, above 100 %. Check the performance data, the SMVs and the available minutes before trusting it.`);
    }
  }

  const kpis: LayoutKpis = {
    styleSmv: styleSmvValue,
    effectiveStyleSmv,
    plannedMP: settings.plannedMP,
    layoutMP,
    layoutPeople,
    distinctOperators: operatorUnits.size,
    unstaffedPositions,
    pitchTime: cl,
    taktTime: taktTime(settings.targetOutputPerHour),
    minimumMP: settings.targetEfficiencyPct === null
      ? null
      : minimumManpower(styleSmvValue, settings.targetOutputPerHour, settings.targetEfficiencyPct),
    ucl: limits?.ucl ?? null,
    lcl: limits?.lcl ?? null,
    bottleneckWorkload: bottleneck,
    bottleneckSeqs,
    potentialOutput: potential,
    standardPaceOutput: actual,
    balancingLoss: loss?.loss ?? null,
    balancingLossPct: loss?.lossPct ?? null,
    balanceEfficiencyPct: balanceEffPct,
    plannedOutput: planned,
    plannedLineEfficiencyPct: plannedLineEffPct,
    predictedBottleneckWorkload: predictedBottleneck,
    predictedOutput: predicted,
    predictedLineEfficiencyPct: predictedLineEffPct,
    totalAMan: validOps.some((o) => o.aMan === null) ? null : validOps.reduce((s, o) => s + (o.aMan ?? 0), 0),
    totalRMan: cl === null ? null : validOps.reduce((s, o) => s + (o.rMan ?? 0), 0),
    assignedOperationCount: validOps.filter((o) => o.rate !== null).length,
    unassignedOperationCount: validOps.filter((o) => o.rate === null && o.allocationValid).length,
    invalidAllocationCount: validOps.filter((o) => !o.allocationValid).length,
  };

  return { operations, workstations: wsMetrics, units, kpis, minuteViolations, warnings: warnings.items };
}

/** Stable ascending sequence order; invalid (NaN) sequences keep their relative order. */
function bySeq(a: { seq: number }, b: { seq: number }): number {
  return a.seq - b.seq || 0;
}

/**
 * F18 — Σ (allocated × op workload) ÷ Av. 0 for an empty WS; null when Av ≤ 0
 * or when an op that receives minutes here has no workload (e.g. it is split
 * onto a WS that breaks the minute rule) — never a silently understated load.
 */
function weightedLoad(
  entries: readonly AllocationEntry[],
  avMin: number,
  workloadOf: (seq: number) => number | null,
): number | null {
  if (avMin <= 0) return null;
  let total = 0;
  for (const e of entries) {
    const w = workloadOf(e.seq);
    if (w === null) {
      if (e.allocatedMinutes > EPSILON) return null;
      continue;
    }
    total += e.allocatedMinutes * w;
  }
  return total / avMin;
}

/** Max of the values, or null when empty or ANY value is null (an unassigned op blocks output). */
function maxOrNull(values: readonly (number | null)[]): number | null {
  if (values.length === 0) return null;
  let max = -Infinity;
  for (const v of values) {
    if (v === null) return null;
    if (v > max) max = v;
  }
  return max;
}

function emptyOperation(seq: number, operation: string, mcType: string): OperationMetrics {
  return {
    seq, operation, mcType, smv: null,
    assignedWsNos: [], supportWsNos: [],
    assignedMinutes: 0, supportMinutes: 0, allocatedMinutes: 0,
    rate: null, workload: null, effectiveWorkContent: null,
    allocationValid: true, aMan: 0, rMan: null, manpowerGap: null,
    predictedRate: null, predictedWorkload: null, controlStatus: null,
  };
}
