// ─── Master / simulated data types (Phase 2) ────────────────────────────────
// Shapes of the reference data the balancing system works with: machine types,
// lines, machine inventory, operators (attendance, training), styles with
// their operation breakdown, operator skill and IoT performance history.
// Phase 2 fills them with SIMULATED data; later they map to NIDLE APIs
// (master-data machine types / employees, IoT skill matrix, operation analysis).

import type { OBOperation } from "./lineBalancing.types.ts";

export interface MachineTypeInfo {
  /** Short code used on OB rows and workstations, e.g. "OVL". */
  code: string;
  name: string;
  /** Manual / helper station that may join any WS (nidle `MachineType.isHelper`). */
  isHelper: boolean;
}

export interface LineInfo {
  id: string;
  name: string;
  unit: string;
}

/** Machines physically available on a line, per machine type. */
export interface MachineInventoryRecord {
  lineId: string;
  mcType: string;
  count: number;
}

export interface OperatorRecord {
  id: string;
  name: string;
  /** Present for today's shift (attendance). */
  present: boolean;
  /** Operation names this operator is trained / certified for (TR operations). */
  trainedOperations: string[];
}

/** One style with its operation breakdown (OB). */
export interface StyleRecord {
  id: string;
  styleNo: string;
  buyer: string;
  item: string;
  ob: OBOperation[];
}

/** Operator × machine-type skill as a performance ratio (SMV ÷ CT). */
export interface MachineSkillData {
  operatorId: string;
  mcType: string;
  performance: number;
}

/**
 * Operator × operation IoT history, keyed by operation NAME so it is
 * style-independent (an operator who sews "Side Seam" on any style).
 */
export interface OperationHistoryData {
  operatorId: string;
  operation: string;
  performance: number;
  sampleCount: number;
}

export interface LineBalancingDataset {
  /** Always true for Phase 2 data — never present it as NIDLE production data. */
  isSimulated: boolean;
  machineTypes: MachineTypeInfo[];
  lines: LineInfo[];
  machineInventory: MachineInventoryRecord[];
  operators: OperatorRecord[];
  styles: StyleRecord[];
  machineSkills: MachineSkillData[];
  operationHistory: OperationHistoryData[];
}
