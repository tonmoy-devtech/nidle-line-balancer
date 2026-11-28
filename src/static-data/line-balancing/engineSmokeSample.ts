// SIMULATED DATA — not NIDLE production data.
// The audited 5-operation worked example (Phase 1 spec), used by the
// development status page to prove the engine runs in the browser build.
import type { LayoutInput, OpRef, Workstation } from "../../types/pre-production/lineBalancing.types.ts";

const ref = (seq: number): OpRef => ({ seq, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 });
const station = (no: number, mcType: string, seqs: number[]): Workstation => ({
  id: `ws-${no}`, no, mcType, operator: `OP${no}`, deviceId: "", avMin: 60, supMin: 0,
  assignOps: seqs.map(ref), supportOps: [], groups: { assign: [], support: [] },
});

export const ENGINE_SMOKE_SAMPLE: LayoutInput = {
  ob: [
    { seq: 1, operation: "Shoulder Join", mcType: "OVL", smv: 0.3, dep: null },
    { seq: 2, operation: "Side Seam", mcType: "OVL", smv: 0.6, dep: null },
    { seq: 3, operation: "Sleeve Hem", mcType: "FL", smv: 0.25, dep: null },
    { seq: 4, operation: "Label Attach", mcType: "SNLS", smv: 0.1, dep: null },
    { seq: 5, operation: "Care Label", mcType: "SNLS", smv: 0.15, dep: null },
  ],
  workstations: [
    station(1, "OVL", [1]), station(2, "OVL", [2]), station(3, "OVL", [2]),
    station(4, "FL", [3]), station(5, "SNLS", [4, 5]),
  ],
  mergeConfigs: [],
  settings: {
    plannedMP: 5, balanceTolerancePct: 10, targetEfficiencyPct: 85,
    targetOutputPerHour: 170, expectedNptPct: 0, supportMode: "minutes",
  },
};

/** Expected values from the approved specification (independently derived). */
export const ENGINE_SMOKE_EXPECTED = {
  styleSmv: 1.4,
  pitchTime: 0.28,
  bottleneckWorkload: 0.3,
  potentialOutput: 300 / 1.4,
  standardPaceOutput: 200,
  balanceEfficiencyPct: 1400 / 15,
  plannedLineEfficiencyPct: (238 / 300) * 100,
} as const;
