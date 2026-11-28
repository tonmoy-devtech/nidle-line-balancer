// ─── Master data service (Phase 4c, plan §5) ────────────────────────────────
// Promise API over the SIMULATED dataset, the same shape a NIDLE API service
// will have later. Read-only: nothing here changes master data.
import { LINE_BALANCING_DATASET } from "../../static-data/line-balancing/index.ts";
import { styleSmv } from "../../utils/line-balancing/lineBalancingCalculations.ts";
import type { LineBalancingDataset, LineInfo, StyleRecord } from "../../types/pre-production/lineBalancingData.types.ts";

export interface StyleSummary {
  id: string;
  styleNo: string;
  buyer: string;
  item: string;
  operationCount: number;
  /** F1 Style SMV from the engine. */
  styleSmv: number;
}

export interface MasterData {
  dataset: LineBalancingDataset;
  styles: StyleSummary[];
  lines: LineInfo[];
  isSimulated: boolean;
}

export function summarizeStyle(style: StyleRecord): StyleSummary {
  return {
    id: style.id,
    styleNo: style.styleNo,
    buyer: style.buyer,
    item: style.item,
    operationCount: style.ob.length,
    styleSmv: styleSmv(style.ob.map((o) => o.smv)),
  };
}

export function masterDataFrom(dataset: LineBalancingDataset): MasterData {
  return { dataset, styles: dataset.styles.map(summarizeStyle), lines: dataset.lines, isSimulated: dataset.isSimulated };
}

/** The whole (simulated) master data set. */
export async function loadMasterData(): Promise<MasterData> {
  return masterDataFrom(LINE_BALANCING_DATASET);
}

/** Master-data machine inventory of one line (machine type → count). */
export function lineInventory(dataset: LineBalancingDataset, lineId: string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const rec of dataset.machineInventory) if (rec.lineId === lineId) out[rec.mcType] = rec.count;
  return out;
}
