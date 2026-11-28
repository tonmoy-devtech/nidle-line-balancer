// Public API of the calculation engine.
export * from "../../types/pre-production/lineBalancing.types.ts";
export * from "./lineBalancingConstants.ts";
export * from "./lineBalancingCalculations.ts";
export { computeLayoutMetrics } from "./layoutMetrics.ts";
export { allocateWorkstation, resolveSection } from "./workstationAllocation.ts";
export type { ValidOperation, SectionItem, SectionResolution, RawAllocationEntry, WorkstationAllocation } from "./workstationAllocation.ts";
export { buildUnits, splitMergedAvailableMinutes, mergedGroupLoad } from "./workstationMerge.ts";
export type { UnitDefinition } from "./workstationMerge.ts";
export { buildPerformanceLookup, resolvePerformance } from "./operatorPerformance.ts";
export type { PerformanceLookup } from "./operatorPerformance.ts";
export {
  WarningCollector,
  isFiniteNumber,
  positiveOrNull,
  nonNegativeOrNull,
  normalizeOperator,
  normalizeMcType,
} from "./lineBalancingValidation.ts";
// Phase 2 — precedence, layout constraints, evaluation, dataset adapters
export { buildPrecedenceGraph, parseDependency, isAssemblyPart } from "./precedence.ts";
export type { PrecedenceGraph, PrecedenceSource, ParsedDependency, PrecedenceOptions } from "./precedence.ts";
export { validateLayoutConstraints } from "./layoutConstraints.ts";
export type { ConstraintContext, ConstraintReport } from "./layoutConstraints.ts";
export { evaluateLayout } from "./layoutEvaluation.ts";
export type { LayoutEvaluation } from "./layoutEvaluation.ts";
export { performanceDataForStyle, trainedOperationsMap, presentOperatorIds } from "./datasetAdapters.ts";
export { checkWorkstationMinutes } from "./lineBalancingValidation.ts";
