// SIMULATED DATA — not NIDLE production data.
// Machine types used by the simulated styles. Codes follow NIDLE short names;
// IRON and HELPER are manual / helper stations (also in FREE_TYPES).
import type { MachineTypeInfo } from "../../types/pre-production/lineBalancingData.types.ts";

export const MACHINE_TYPES: MachineTypeInfo[] = [
  { code: "SNLS", name: "Single Needle Lockstitch", isHelper: false },
  { code: "DNLS", name: "Double Needle Lockstitch", isHelper: false },
  { code: "OVL", name: "Overlock", isHelper: false },
  { code: "FL", name: "Flatlock", isHelper: false },
  { code: "BTN", name: "Button Attach", isHelper: false },
  { code: "BH", name: "Buttonhole", isHelper: false },
  { code: "BAR", name: "Bar Tack", isHelper: false },
  { code: "KAN", name: "Kansai Special", isHelper: false },
  { code: "ZZ", name: "Zigzag / Zipper", isHelper: false },
  { code: "IRON", name: "Iron / Press", isHelper: true },
  { code: "HELPER", name: "Helper / Manual Table", isHelper: true },
];

/** Machine types that need a sewing machine (inventory + skill apply). */
export const MACHINE_CODES: string[] = MACHINE_TYPES.filter((m) => !m.isHelper).map((m) => m.code);
