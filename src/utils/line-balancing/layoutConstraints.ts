// ─── Layout constraints (Phase 2) ───────────────────────────────────────────
// Hard production constraints checked on any layout — manual or automatic.
// Never modifies the layout; every problem is a coded, error-severity warning
// (MISSING_SKILL_DATA is info only when the rules allow a missing record).
// Separate from computeLayoutMetrics so the
// approved formulas are untouched.
//
//   MACHINE_TYPE_MISMATCH          an assigned op needs a machine other than the WS machine
//                                  (FREE_TYPES / helper types may join any WS — v3 rule)
//   MACHINE_INVENTORY_EXCEEDED     more WS use a machine type than the line owns
//   PRECEDENCE_VIOLATION           an op starts on an earlier WS than the LAST WS where one of its
//                                  predecessors is done (assigned, split share or support)
//   TRAINING_REQUIRED_UNQUALIFIED  a TR op is given to an operator not trained for it
//   SKILL_BELOW_THRESHOLD          operator's machine-type performance < minimum (0.70)
//   MISSING_SKILL_DATA             no valid skill record for that operator × machine type:
//                                  error, or info when limits.allowMissingSkill (one rule with AI Suggest)
//   MAX_OPERATIONS_PER_WORKSTATION more distinct ops on a WS than allowed (3)
//   MAX_PARTS_PER_WORKSTATION      more distinct parts on a WS than allowed (2)
//   MERGED_WORKSTATIONS_FAR_APART  WARNING only: a merged group's members are further apart on
//                                  the line than the PROVISIONAL proximity rule allows
//   SUPPORT_WORKSTATION_FAR_APART  WARNING only: a support WS is further from the nearest WS where
//                                  the supported operation is assigned than that rule allows

import { DEFAULT_CONSTRAINT_LIMITS, FREE_TYPES, type ConstraintLimits } from "./lineBalancingConstants.ts";
import { buildPrecedenceGraph, type PrecedenceGraph } from "./precedence.ts";
import { normalizeMcType, normalizeOperator, WarningCollector } from "./lineBalancingValidation.ts";
import { buildSkillIndex, skillVerdict } from "./skillRule.ts";
import { mergedGroupProximityViolations, proximityRuleActive, supportProximityViolations } from "./workstationProximity.ts";
import type {
  EngineWarning,
  LayoutInput,
  MachineSkillRecord,
  OBOperation,
  Workstation,
} from "../../types/pre-production/lineBalancing.types.ts";

export interface ConstraintContext {
  /** Machines available on the line per machine type. Omit / null = not checked. */
  machineInventory?: Readonly<Record<string, number>> | null;
  /** Extra helper machine types (master-data `isHelper`) besides FREE_TYPES. */
  helperMachineTypes?: readonly string[];
  /** operatorId → operation names the operator is trained for. Omit / null = not checked. */
  trainedOperations?: ReadonlyMap<string, ReadonlySet<string>> | null;
  /** Operator × machine-type skill. Omit / null = not checked. */
  machineSkills?: readonly MachineSkillRecord[] | null;
  limits?: Partial<ConstraintLimits>;
  /** PROVISIONAL (Phase 2 assumption 1): assembly-chain part names for precedence inference. */
  assemblyPartNames?: ReadonlySet<string>;
  /**
   * Manpower policy tolerance around Planned MP (0.05 = ± 5 %). Omit / null =
   * not checked. Applied by evaluateLayout (it needs Layout MP people from the
   * metrics), not by validateLayoutConstraints.
   */
  manpowerTolerance?: number | null;
  /**
   * PROVISIONAL operator proximity (workstationProximity.ts): max line-position
   * step inside a merged group. Omit / null = not checked. A violation is a
   * WARNING here (the provisional model can be wrong for a given line); AI
   * Suggest treats it as hard and never proposes one.
   */
  mergedWorkstationMaxGap?: number | null;
}

export interface ConstraintReport {
  warnings: EngineWarning[];
  precedence: PrecedenceGraph;
  /** Number of error-severity findings. 0 = the layout respects every hard constraint. */
  errorCount: number;
  /** Machines the layout uses per machine type (non-helper). */
  machinesUsed: Record<string, number>;
}

export function validateLayoutConstraints(input: LayoutInput, context: ConstraintContext = {}): ConstraintReport {
  const warnings = new WarningCollector();
  const limits: ConstraintLimits = { ...DEFAULT_CONSTRAINT_LIMITS, ...context.limits };
  const helpers = new Set([...FREE_TYPES, ...(context.helperMachineTypes ?? []).map(normalizeMcType)]);
  const isFree = (mc: string): boolean => helpers.has(normalizeMcType(mc));
  const skills = context.machineSkills ? buildSkillIndex(context.machineSkills) : null;

  const opBySeq = new Map<number, OBOperation>();
  for (const op of input.ob ?? []) if (!opBySeq.has(op.seq)) opBySeq.set(op.seq, op);
  const precedence = buildPrecedenceGraph(input.ob ?? [], warnings, { assemblyPartNames: context.assemblyPartNames });

  const workstations = [...(input.workstations ?? [])].sort((a, b) => a.no - b.no);
  const opsOn = (ws: Workstation): OBOperation[] => {
    const seqs = new Set([...ws.assignOps, ...ws.supportOps].map((r) => r.seq));
    return [...seqs].map((s) => opBySeq.get(s)).filter((o): o is OBOperation => o !== undefined);
  };

  const machinesUsed: Record<string, number> = {};
  const wsOf = new Map<number, number[]>(); // seq → every WS where it is done (assigned or support), ascending

  for (const ws of workstations) {
    const assigned = [...new Set(ws.assignOps.map((r) => r.seq))]
      .sort((a, b) => a - b)
      .map((s) => opBySeq.get(s))
      .filter((o): o is OBOperation => o !== undefined);
    const all = opsOn(ws);
    for (const op of all) {
      const list = wsOf.get(op.seq) ?? [];
      if (!list.includes(ws.no)) list.push(ws.no);
      wsOf.set(op.seq, list);
    }

    // ── Machine type: the WS machine, or the first non-helper assigned op's machine (v3 rule) ──
    const wsMc = normalizeMcType(ws.mcType) || normalizeMcType(assigned.find((o) => !isFree(o.mcType))?.mcType);
    for (const op of assigned) {
      const opMc = normalizeMcType(op.mcType);
      if (!isFree(opMc) && opMc !== wsMc) {
        warnings.add("MACHINE_TYPE_MISMATCH", "error",
          `WS${ws.no} is a ${wsMc || "—"} station but seq ${op.seq} "${op.operation}" needs ${opMc}.`,
          { wsNo: ws.no, seq: op.seq, mcType: opMc });
      }
    }
    if (all.length > 0 && wsMc !== "" && !isFree(wsMc)) machinesUsed[wsMc] = (machinesUsed[wsMc] ?? 0) + 1;

    // ── Workload shape limits ──
    if (all.length > limits.maxOperationsPerWorkstation) {
      warnings.add("MAX_OPERATIONS_PER_WORKSTATION", "error",
        `WS${ws.no} has ${all.length} operations; the limit is ${limits.maxOperationsPerWorkstation}.`, { wsNo: ws.no });
    }
    const parts = new Set(all.map((o) => (o.part?.partName ?? "").trim().toUpperCase()).filter((p) => p !== ""));
    if (parts.size > limits.maxPartsPerWorkstation) {
      warnings.add("MAX_PARTS_PER_WORKSTATION", "error",
        `WS${ws.no} handles ${parts.size} parts; the limit is ${limits.maxPartsPerWorkstation}.`, { wsNo: ws.no });
    }

    // ── Operator: training and machine skill ──
    const operator = normalizeOperator(ws.operator);
    if (operator === null) continue;
    if (context.trainedOperations) {
      const trained = context.trainedOperations.get(operator);
      for (const op of all) {
        if (op.isTrainingRequired && !trained?.has(op.operation)) {
          warnings.add("TRAINING_REQUIRED_UNQUALIFIED", "error",
            `Operator "${operator}" on WS${ws.no} is not trained for "${op.operation}" (seq ${op.seq}), which requires training.`,
            { wsNo: ws.no, seq: op.seq, operatorId: operator });
        }
      }
    }
    if (skills) {
      for (const mc of new Set(assigned.map((o) => normalizeMcType(o.mcType)).filter((m) => !isFree(m)))) {
        const skill = skills.get(operator, mc);
        const verdict = skillVerdict(skill, limits.minSkillPerformance, limits.allowMissingSkill);
        if (verdict === "missing") {
          warnings.add("MISSING_SKILL_DATA", "error",
            `No ${mc} skill data for operator "${operator}" on WS${ws.no}. A missing skill record is not allowed by the rules (the same rule AI Suggest uses).`,
            { wsNo: ws.no, operatorId: operator, mcType: mc });
        } else if (verdict === "allowedMissing") {
          warnings.add("MISSING_SKILL_DATA", "info",
            `No ${mc} skill data for operator "${operator}" on WS${ws.no}; allowed by the rules.`, { wsNo: ws.no, operatorId: operator, mcType: mc });
        } else if (verdict === "below") {
          warnings.add("SKILL_BELOW_THRESHOLD", "error",
            `Operator "${operator}" on WS${ws.no} has ${mc} performance ${skill}; the minimum is ${limits.minSkillPerformance}.`,
            { wsNo: ws.no, operatorId: operator, mcType: mc });
        }
      }
    }
  }

  // ── Machine inventory ──
  if (context.machineInventory) {
    for (const [mc, used] of Object.entries(machinesUsed)) {
      const available = context.machineInventory[mc] ?? 0;
      if (used > available) {
        warnings.add("MACHINE_INVENTORY_EXCEEDED", "error",
          `The layout uses ${used} ${mc} machines but the line has ${available}.`, { mcType: mc });
      }
    }
  }

  // ── Precedence order on the line: firstWs(op) ≥ lastWs(predecessor) ──
  // Every WS that does an op — its assigned WS, each share of a split and each
  // support WS — produces pieces of it in parallel, and the line flows
  // WS1 → WSn. So an op may start only at or after the LAST WS where each of
  // its predecessors is done; otherwise pieces of the predecessor would have to
  // travel back up the line. The same WS is allowed.
  for (const [seq, preds] of precedence.predecessors) {
    const at = wsOf.get(seq)?.[0];
    if (at === undefined) continue;
    for (const p of preds) {
      const pWs = wsOf.get(p);
      const pLast = pWs?.[pWs.length - 1];
      if (pWs === undefined || pLast === undefined || at >= pLast) continue;
      const message = pWs.length === 1
        ? `Seq ${seq} starts on WS${at}, before its predecessor seq ${p} on WS${pLast}.`
        : `Seq ${seq} starts on WS${at}, but its predecessor seq ${p} is also done on WS${pLast} ` +
          `(seq ${p} is on ${pWs.map((n) => `WS${n}`).join(", ")}); every WS of seq ${p} must come at or before WS${at}.`;
      warnings.add("PRECEDENCE_VIOLATION", "error", message, { wsNo: at, seq });
    }
  }

  // ── Operator proximity (PROVISIONAL flow-order model): warning only ──
  if (proximityRuleActive(context.mergedWorkstationMaxGap)) {
    const gap = context.mergedWorkstationMaxGap;
    for (const v of mergedGroupProximityViolations(input.mergeConfigs ?? [], workstations.map((w) => w.no), gap)) {
      warnings.add("MERGED_WORKSTATIONS_FAR_APART", "warning",
        `One operator runs ${v.wsNos.map((n) => `WS${n}`).join(" + ")}, which are ${v.step} line positions apart; ` +
        `the provisional proximity rule allows ${gap}. Positions follow WS numbers (no floor-layout data yet).`,
        { wsNo: v.wsNos[0] });
    }
    for (const v of supportProximityViolations(workstations, gap)) {
      warnings.add("SUPPORT_WORKSTATION_FAR_APART", "warning",
        `WS${v.wsNo} supports seq ${v.seq}, which is assigned ${v.distance} line positions away (nearest: WS${v.nearestAssignedWsNo}); ` +
        `the provisional proximity rule allows ${gap}. Positions follow WS numbers (no floor-layout data yet).`,
        { wsNo: v.wsNo, seq: v.seq });
    }
  }

  const errorCount = warnings.items.filter((w) => w.severity === "error").length;
  return { warnings: warnings.items, precedence, errorCount, machinesUsed };
}
