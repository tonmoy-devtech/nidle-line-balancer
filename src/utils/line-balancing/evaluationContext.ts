// ─── Evaluation context for stored layouts (Phase 4b) ───────────────────────
// Rebuilds the engine's ConstraintContext from a document's own master-data
// snapshot, so a stored layout is always evaluated against the data it was
// made with. Mirrors optimizer/layoutMaterializer.ts constraintContextFor();
// a test proves both give the same evaluation.
// Spec: docs/phase-4/phase-4b-scope.md §7.

import { evaluateLayout, type LayoutEvaluation } from "./layoutEvaluation.ts";
import { trainedOperationsMap } from "./datasetAdapters.ts";
import { DEFAULT_CONSTRAINT_LIMITS, ENGINE_VERSION } from "./lineBalancingConstants.ts";
import type { ConstraintContext } from "./layoutConstraints.ts";
import type { LayoutInput } from "../../types/pre-production/lineBalancing.types.ts";
import type { OptimizerInput } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import type {
  ApprovedKpiSnapshot,
  EvaluationContextSnapshot,
  LayoutDocument,
} from "../../types/pre-production/lineBalancingUi.types.ts";

/** Plain-JSON copy of the master data a layout needs (decision D2). */
export function snapshotContext(input: Pick<OptimizerInput, "machineInventory" | "helperMachineTypes" | "operators">): EvaluationContextSnapshot {
  return {
    machineInventory: { ...input.machineInventory },
    helperMachineTypes: [...input.helperMachineTypes],
    operators: input.operators.map((o) => ({ id: o.id, name: o.name, present: o.present, trainedOperations: [...o.trainedOperations] })),
  };
}

/** Only `layout.performance` is read from the layout (machine skills). */
export type ContextSource = Pick<LayoutDocument, "rules" | "context"> & { layout: Pick<LayoutInput, "performance"> };

export function evaluationContextFor(doc: ContextSource): ConstraintContext {
  return {
    machineInventory: doc.context.machineInventory,
    helperMachineTypes: doc.context.helperMachineTypes,
    trainedOperations: doc.rules.enforceTraining ? trainedOperationsMap(doc.context.operators) : null,
    machineSkills: doc.layout.performance?.machineSkills ?? null,
    limits: {
      maxOperationsPerWorkstation: doc.rules.maxOperationsPerWorkstation,
      maxPartsPerWorkstation: doc.rules.maxPartsPerWorkstation,
      minSkillPerformance: doc.rules.minSkillPerformance,
      allowMissingSkill: doc.rules.allowMissingSkill ?? DEFAULT_CONSTRAINT_LIMITS.allowMissingSkill,
    },
    assemblyPartNames: new Set(doc.rules.assemblyPartNames),
    // Manpower policy: a layout stored before the rule has no tolerance and is
    // not checked (its evaluation and approval behaviour stay as they were).
    manpowerTolerance: doc.rules.manpowerTolerance ?? null,
    // Operator proximity: a layout stored before the rule is not checked.
    mergedWorkstationMaxGap: doc.rules.mergedWorkstationMaxGap ?? null,
  };
}

/** The one evaluation of a stored layout: the audited engine, nothing else. */
export function evaluateDocument(doc: Pick<LayoutDocument, "layout" | "rules" | "context">): LayoutEvaluation {
  return evaluateLayout(doc.layout, evaluationContextFor(doc));
}

export function approvedKpiSnapshot(evaluation: LayoutEvaluation): ApprovedKpiSnapshot {
  const k = evaluation.metrics.kpis;
  return {
    feasible: evaluation.feasible,
    layoutMP: k.layoutMP,
    distinctOperators: k.distinctOperators,
    bottleneckWorkload: k.bottleneckWorkload,
    standardPaceOutput: k.standardPaceOutput,
    plannedOutput: k.plannedOutput,
    predictedOutput: k.predictedOutput,
    balanceEfficiencyPct: k.balanceEfficiencyPct,
    plannedLineEfficiencyPct: k.plannedLineEfficiencyPct,
    predictedLineEfficiencyPct: k.predictedLineEfficiencyPct,
    minuteViolationCount: evaluation.metrics.minuteViolations.length,
    metricErrorCount: evaluation.metrics.warnings.filter((w) => w.severity === "error").length,
    constraintErrorCount: evaluation.constraints.errorCount,
  };
}

export interface ApprovalComparison {
  /** True when the live result equals the stored approval snapshot exactly. */
  matches: boolean;
  engineVersionChanged: boolean;
  approvedEngineVersion: string;
  currentEngineVersion: string;
  differences: { field: keyof ApprovedKpiSnapshot; approved: number | boolean | null; current: number | boolean | null }[];
}

/**
 * Compares the live evaluation of an approved version with its approval
 * snapshot (decision D7). Exact comparison: the engine is deterministic, so
 * any difference means the engine or the data changed.
 */
export function compareWithApproved(doc: LayoutDocument, evaluation: LayoutEvaluation): ApprovalComparison | null {
  if (!doc.approval) return null;
  const now = approvedKpiSnapshot(evaluation);
  const then = doc.approval.kpiSnapshot;
  const differences = (Object.keys(then) as (keyof ApprovedKpiSnapshot)[])
    .filter((field) => !Object.is(then[field], now[field]))
    .map((field) => ({ field, approved: then[field], current: now[field] }));
  return {
    matches: differences.length === 0,
    engineVersionChanged: doc.approval.engineVersion !== ENGINE_VERSION,
    approvedEngineVersion: doc.approval.engineVersion,
    currentEngineVersion: ENGINE_VERSION,
    differences,
  };
}
