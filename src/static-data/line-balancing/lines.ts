// SIMULATED DATA — not NIDLE production data.
// 12 sewing lines and the machines available on each (seeded, deterministic).
import type { LineInfo, MachineInventoryRecord } from "../../types/pre-production/lineBalancingData.types.ts";
import { MACHINE_CODES } from "./machineTypes.ts";
import { intBetween, seededRandom } from "./seededRandom.ts";

const LINE_COUNT = 12;
const INVENTORY_SEED = 20261128;

export const LINES: LineInfo[] = Array.from({ length: LINE_COUNT }, (_, i) => {
  const n = String(i + 1).padStart(2, "0");
  return { id: `L${n}`, name: `Line ${n}`, unit: i < 6 ? "Unit A — Ground Floor" : "Unit B — 2nd Floor" };
});

/**
 * Minimum machines per type on every line, sized so a one-operation-per-WS
 * layout of the largest simulated style fits (e.g. the Jacket needs 12 SNLS,
 * the Hoodie 8 OVL). Each line then gets 0–3 extra machines of each type.
 */
const MIN_MACHINES: Record<string, number> = {
  SNLS: 13, DNLS: 3, OVL: 8, FL: 3, BTN: 1, BH: 1, BAR: 2, KAN: 2, ZZ: 2,
};
const MAX_EXTRA = 3;

export const MACHINE_INVENTORY: MachineInventoryRecord[] = (() => {
  const rand = seededRandom(INVENTORY_SEED);
  return LINES.flatMap((line) =>
    MACHINE_CODES.map((mcType) => ({
      lineId: line.id,
      mcType,
      count: (MIN_MACHINES[mcType] ?? 1) + intBetween(rand, 0, MAX_EXTRA),
    })),
  );
})();

/** Inventory of one line as { mcType: count }. */
export function inventoryForLine(lineId: string): Record<string, number> {
  const result: Record<string, number> = {};
  for (const rec of MACHINE_INVENTORY) if (rec.lineId === lineId) result[rec.mcType] = rec.count;
  return result;
}
