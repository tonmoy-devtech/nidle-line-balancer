// Builds an OptimizerInput from the (simulated or real) master dataset.
import { performanceDataForStyle } from "../datasetAdapters.ts";
import type { LayoutSettings } from "../../../types/pre-production/lineBalancing.types.ts";
import type { LineBalancingDataset } from "../../../types/pre-production/lineBalancingData.types.ts";
import type { OptimizerInput, ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export function optimizerInputForStyle(
  dataset: LineBalancingDataset,
  styleId: string,
  lineId: string,
  settings: LayoutSettings,
  rules?: Partial<ProvisionalRules>,
): OptimizerInput {
  const style = dataset.styles.find((s) => s.id === styleId);
  if (!style) throw new Error(`Unknown style ${styleId}`);
  const inventory: Record<string, number> = {};
  for (const rec of dataset.machineInventory) if (rec.lineId === lineId) inventory[rec.mcType] = rec.count;
  const perf = performanceDataForStyle(style, dataset.operationHistory, dataset.machineSkills);
  return {
    ob: style.ob,
    operators: dataset.operators.map((o) => ({ id: o.id, name: o.name, present: o.present, trainedOperations: [...o.trainedOperations] })),
    machineSkills: perf.machineSkills,
    operationHistory: perf.operationHistory,
    machineInventory: inventory,
    helperMachineTypes: dataset.machineTypes.filter((m) => m.isHelper).map((m) => m.code),
    settings,
    ...(rules ? { rules } : {}),
  };
}
