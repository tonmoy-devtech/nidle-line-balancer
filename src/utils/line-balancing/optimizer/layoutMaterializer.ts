// ─── Station plan → LayoutInput ─────────────────────────────────────────────
// Turns a plan + operator assignment into the exact input the audited engine
// takes, so every KPI of a generated layout comes from computeLayoutMetrics.
import { splitMergedAvailableMinutes } from "../workstationMerge.ts";
import { DEFAULT_AV_FOR_PLAN, FREE_TYPES } from "./optimizerConstants.ts";
import { DEFAULT_CONSTRAINT_LIMITS } from "../lineBalancingConstants.ts";
import { trainedOperationsMap } from "../datasetAdapters.ts";
import { normalizeMcType } from "../lineBalancingValidation.ts";
import type { ConstraintContext } from "../layoutConstraints.ts";
import type { LayoutInput, OpRef, Workstation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { OptimizerInput, ProvisionalRules, StationPlan } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { TaskGraph } from "./taskGraph.ts";

const ref = (seq: number): OpRef => ({ seq, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 });

export function materializeLayout(
  input: OptimizerInput,
  graph: TaskGraph,
  plan: StationPlan,
  assignment: readonly string[],
): LayoutInput {
  const unitOf = new Map<number, number>();
  plan.units.forEach((unit, u) => unit.forEach((i) => unitOf.set(i, u)));
  const avOf = new Map<number, number>();
  for (const unit of plan.units) {
    if (unit.length === 1) {
      avOf.set(unit[0] as number, DEFAULT_AV_FOR_PLAN);
    } else {
      const split = splitMergedAvailableMinutes(unit.map((i) => plan.stations[i]?.load ?? 0));
      unit.forEach((i, k) => avOf.set(i, split[k] ?? 0));
    }
  }

  const workstations: Workstation[] = plan.stations.map((st, i) => {
    const firstTask = graph.tasks.get(st.tasks[0]?.seq ?? -1);
    return {
      id: `ws-${i + 1}`,
      no: i + 1,
      mcType: st.machine ?? firstTask?.mcType ?? "",
      operator: assignment[unitOf.get(i) ?? -1] ?? "",
      deviceId: "",
      avMin: avOf.get(i) ?? DEFAULT_AV_FOR_PLAN,
      supMin: st.support?.minutes ?? 0,
      assignOps: st.tasks.map((t) => ref(t.seq)),
      supportOps: st.support ? [ref(st.support.seq)] : [],
      groups: { assign: [], support: [] },
    };
  });

  return {
    ob: input.ob,
    workstations,
    mergeConfigs: plan.units.filter((u) => u.length > 1).map((u) => ({ id: null, wsIds: u.map((i) => i + 1) })),
    settings: { ...input.settings, supportMode: "minutes" },
    performance: { operationHistory: input.operationHistory, machineSkills: input.machineSkills },
    availableOperatorIds: input.operators.filter((o) => o.present).map((o) => o.id),
  };
}

/** The constraint context every generated layout is validated against. */
export function constraintContextFor(input: OptimizerInput, rules: ProvisionalRules): ConstraintContext {
  return {
    machineInventory: input.machineInventory,
    helperMachineTypes: input.helperMachineTypes,
    trainedOperations: rules.enforceTraining
      ? trainedOperationsMap(input.operators.map((o) => ({ id: o.id, name: o.name, present: o.present, trainedOperations: o.trainedOperations })))
      : null,
    machineSkills: input.machineSkills,
    limits: {
      maxOperationsPerWorkstation: rules.maxOperationsPerWorkstation,
      maxPartsPerWorkstation: rules.maxPartsPerWorkstation,
      minSkillPerformance: rules.minSkillPerformance,
      allowMissingSkill: rules.allowMissingSkill ?? DEFAULT_CONSTRAINT_LIMITS.allowMissingSkill,
    },
    assemblyPartNames: new Set(rules.assemblyPartNames),
    manpowerTolerance: rules.manpowerTolerance ?? null,
    mergedWorkstationMaxGap: rules.mergedWorkstationMaxGap ?? null,
  };
}

export const isFreeMachine = (mc: string, helperTypes: readonly string[]): boolean =>
  FREE_TYPES.has(normalizeMcType(mc)) || helperTypes.map(normalizeMcType).includes(normalizeMcType(mc));
