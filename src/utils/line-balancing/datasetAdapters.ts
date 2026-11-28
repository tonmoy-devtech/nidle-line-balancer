// ─── Dataset → engine adapters (Phase 2) ────────────────────────────────────
// Turns master / simulated data into the inputs the engine and the constraint
// validator take. Pure functions; no data is changed.

import type { PerformanceData, MachineSkillRecord } from "../../types/pre-production/lineBalancing.types.ts";
import type {
  MachineSkillData,
  OperationHistoryData,
  OperatorRecord,
  StyleRecord,
} from "../../types/pre-production/lineBalancingData.types.ts";

/**
 * Operator × operation history is stored by operation NAME (style-independent);
 * the engine keys performance by the style's seq. Operations not in the style
 * are dropped.
 */
export function performanceDataForStyle(
  style: StyleRecord,
  history: readonly OperationHistoryData[],
  skills: readonly MachineSkillData[],
): PerformanceData {
  const seqByName = new Map<string, number[]>();
  for (const op of style.ob) seqByName.set(op.operation, [...(seqByName.get(op.operation) ?? []), op.seq]);
  return {
    operationHistory: history.flatMap((h) =>
      (seqByName.get(h.operation) ?? []).map((seq) => ({
        operatorId: h.operatorId, seq, performance: h.performance, sampleCount: h.sampleCount,
      }))),
    machineSkills: skills.map((s): MachineSkillRecord => ({ operatorId: s.operatorId, mcType: s.mcType, performance: s.performance })),
  };
}

/** operatorId → trained operation names. */
export function trainedOperationsMap(operators: readonly OperatorRecord[]): Map<string, Set<string>> {
  return new Map(operators.map((o) => [o.id, new Set(o.trainedOperations)]));
}

/** Operators present for the shift (engine `availableOperatorIds`). */
export function presentOperatorIds(operators: readonly OperatorRecord[]): string[] {
  return operators.filter((o) => o.present).map((o) => o.id);
}
