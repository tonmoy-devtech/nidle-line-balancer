// Public API of the Phase 3 optimizer.
export { DEFAULT_PROVISIONAL_RULES, resolveRules } from "./provisionalRules.ts";
export { buildTaskGraph } from "./taskGraph.ts";
export type { TaskGraph, TaskInfo } from "./taskGraph.ts";
export { buildStations } from "./stationBuilder.ts";
export { mergeUnits } from "./stationMerge.ts";
export {
  bottleneckAssignment,
  maximinAssignment,
  perfectMatching,
  createAssignmentContext,
  predictedUnitCycle,
  skillMargin,
} from "./operatorAssignment.ts";
export { materializeLayout, constraintContextFor } from "./layoutMaterializer.ts";
export {
  OBJECTIVE_LABELS,
  attemptAtCycle,
  createSession,
  generateAlternatives,
  meetsTargetOutput,
  predictedManpowerLowerBound,
  optimizeBestSkillFit,
  optimizeMaxOutput,
  optimizeMinManpower,
} from "./objectives.ts";
export { compareAlternatives } from "./layoutComparison.ts";
export type { ComparisonRow } from "./layoutComparison.ts";
export { applyInputChanges, runWhatIf } from "./whatIf.ts";
export type { KpiDelta, WhatIfChange, WhatIfResult } from "./whatIf.ts";
export { optimizerInputForStyle } from "./optimizerInput.ts";
