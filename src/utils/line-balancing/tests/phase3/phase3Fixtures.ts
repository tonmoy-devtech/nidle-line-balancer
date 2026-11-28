// Shared Phase 3 fixtures: the toy style from docs/phase-3 §4.
import type { OBOperation } from "../../../../types/pre-production/lineBalancing.types.ts";
import type { OptimizerInput, OptimizerOperator } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

export const row = (seq: number, operation: string, part: string, mcType: string, smv: number, dep: string | null = null, tr = false): OBOperation =>
  ({ seq, operation, mcType, smv, dep, isTrainingRequired: tr, part: { id: null, partName: part } });

/** A (SNLS 0.30) → B (SNLS 0.20); C (OVL 0.50); B, C → D (OVL 0.25) → E (FL 0.35) → F (HELPER 0.20). SMV 1.80. */
export const TOY_OB: OBOperation[] = [
  row(1, "A", "Prep", "SNLS", 0.3),
  row(2, "B", "Prep", "SNLS", 0.2),
  row(3, "C", "Body", "OVL", 0.5),
  row(4, "D", "Assembly", "OVL", 0.25, "2,3"),
  row(5, "E", "Assembly", "FL", 0.35),
  row(6, "F", "Finishing", "HELPER", 0.2),
];

export const operatorsNamed = (n: number): OptimizerOperator[] =>
  Array.from({ length: n }, (_, i) => ({ id: `P${i + 1}`, name: `P${i + 1}`, present: true, trainedOperations: [] }));

/** Every operator 100 % on every machine: standard pace, so predicted = standard. */
export function toyInput(plannedMP: number, overrides: Partial<OptimizerInput> = {}): OptimizerInput {
  const operators = operatorsNamed(8);
  return {
    ob: TOY_OB.map((o) => ({ ...o, part: { ...o.part } })),
    operators,
    machineSkills: operators.flatMap((o) => ["SNLS", "OVL", "FL"].map((mc) => ({ operatorId: o.id, mcType: mc, performance: 1 }))),
    operationHistory: [],
    machineInventory: { SNLS: 5, OVL: 5, FL: 5 },
    helperMachineTypes: ["HELPER", "IRON"],
    settings: { plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 0, supportMode: "minutes" },
    ...overrides,
  };
}
