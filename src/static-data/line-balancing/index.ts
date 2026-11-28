// SIMULATED DATA — not NIDLE production data.
// The complete Phase 2 dataset. `isSimulated` must be shown wherever the data
// appears so it is never mistaken for NIDLE production data.
import type { LineBalancingDataset } from "../../types/pre-production/lineBalancingData.types.ts";
import { LINES, MACHINE_INVENTORY } from "./lines.ts";
import { MACHINE_TYPES } from "./machineTypes.ts";
import { MACHINE_SKILLS, OPERATION_HISTORY, OPERATORS } from "./operators.ts";
import { STYLES } from "./styles.ts";

export const LINE_BALANCING_DATASET: LineBalancingDataset = {
  isSimulated: true,
  machineTypes: MACHINE_TYPES,
  lines: LINES,
  machineInventory: MACHINE_INVENTORY,
  operators: OPERATORS,
  styles: STYLES,
  machineSkills: MACHINE_SKILLS,
  operationHistory: OPERATION_HISTORY,
};

export { inventoryForLine } from "./lines.ts";
export { MACHINE_CODES } from "./machineTypes.ts";
