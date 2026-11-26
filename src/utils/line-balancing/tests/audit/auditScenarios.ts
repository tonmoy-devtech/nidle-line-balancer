// ─── Audit scenarios ────────────────────────────────────────────────────────
// Three complete, realistic garment lines used for independent verification.
// Hand-derived expected values are documented next to each scenario and in
// docs/audit/phase-1-calculation-audit.md.

import type { LayoutInput, Workstation } from "../../../../types/pre-production/lineBalancing.types.ts";
import type { Scenario } from "./exactOracle.ts";

/**
 * S1 — T-Shirt, simple line, NO parallel operations.
 * Planned MP 6 · tolerance 10 % · Eff 80 % · target 120/hr · NPT 0.
 * Style SMV 2.40 · CL 0.40 · UCL 0.44 · LCL 0.36 · takt 0.50 · min MP ceil(6.0) = 6.
 * Workloads 0.35/0.40/0.30/0.45/0.50/0.40/0.40 → bottleneck 0.50 (Side Seam).
 * Actual 120 · Potential 150 · Loss 30 (20 %) · Balance eff 80 % · Planned 96 · Line eff 64 %.
 */
export const S1_SIMPLE: Scenario = {
  name: "S1 T-Shirt — simple line",
  ops: [
    { seq: 1, name: "Shoulder Join", mc: "OVL", smv: "0.35" },
    { seq: 2, name: "Neck Rib Join", mc: "OVL", smv: "0.40" },
    { seq: 3, name: "Neck Topstitch", mc: "FL", smv: "0.30" },
    { seq: 4, name: "Sleeve Attach", mc: "OVL", smv: "0.45" },
    { seq: 5, name: "Side Seam", mc: "OVL", smv: "0.50" },
    { seq: 6, name: "Bottom Hem", mc: "FL", smv: "0.20" },
    { seq: 7, name: "Sleeve Hem", mc: "FL", smv: "0.20" },
  ],
  stations: [
    { no: 1, operator: "O1", av: "60", assign: [1] },
    { no: 2, operator: "O2", av: "60", assign: [2] },
    { no: 3, operator: "O3", av: "60", assign: [3] },
    { no: 4, operator: "O4", av: "60", assign: [4] },
    { no: 5, operator: "O5", av: "60", assign: [5] },
    { no: 6, operator: "O6", av: "60", assign: [6, 7] },
  ],
  merges: [],
  plannedMP: "6", tolerancePct: "10", efficiencyPct: "80", target: "120", nptPct: "0", mode: "minutes",
  history: [], skills: [],
};

/**
 * S2 — Polo, split / PARALLEL operations.
 * Planned MP 8 · tolerance 10 % · Eff 85 % · target 160/hr · NPT 0.
 * Placket (0.60) WS1+2 · Collar (0.55) WS3+4 · Shoulder (0.25) WS5 · Sleeve (0.70) WS6+7 · Side (0.30) WS8.
 * Style SMV 2.40 · CL 0.30 · UCL 0.33 · LCL 0.27 · takt 0.375 · min MP ceil(7.53) = 8.
 * Workloads 0.30/0.275/0.25/0.35/0.30 → bottleneck 0.35 (Sleeve Attach, pooled 1200/7 pcs/hr).
 * Actual 171.43 · Potential 200 · Loss 28.57 (14.29 %) · Balance eff 85.71 % · Planned 145.71 · Line eff 72.86 %.
 */
export const S2_PARALLEL: Scenario = {
  name: "S2 Polo — parallel operations",
  ops: [
    { seq: 1, name: "Placket Attach", mc: "SNLS", smv: "0.60" },
    { seq: 2, name: "Collar Attach", mc: "SNLS", smv: "0.55" },
    { seq: 3, name: "Shoulder Join", mc: "OVL", smv: "0.25" },
    { seq: 4, name: "Sleeve Attach", mc: "OVL", smv: "0.70" },
    { seq: 5, name: "Side Seam", mc: "OVL", smv: "0.30" },
  ],
  stations: [
    { no: 1, operator: "P1", av: "60", assign: [1] },
    { no: 2, operator: "P2", av: "60", assign: [1] },
    { no: 3, operator: "P3", av: "60", assign: [2] },
    { no: 4, operator: "P4", av: "60", assign: [2] },
    { no: 5, operator: "P5", av: "60", assign: [3] },
    { no: 6, operator: "P6", av: "60", assign: [4] },
    { no: 7, operator: "P7", av: "60", assign: [4] },
    { no: 8, operator: "P8", av: "60", assign: [5] },
  ],
  merges: [],
  plannedMP: "8", tolerancePct: "10", efficiencyPct: "85", target: "160", nptPct: "0", mode: "minutes",
  history: [], skills: [],
};

/**
 * S3 — Hoodie excerpt: MERGED WS, SUPPORT time, DIFFERENT operator performance.
 * Planned MP 6 (layout uses 5) · tolerance 15 % · Eff 80 % · no target · NPT 5 %.
 * Hood Attach 0.60 split WS1 (A) + WS2 (B) · Kangaroo Pocket 0.30 WS3 (C) which also supports Thread Trim
 * for 10 min · Drawcord 0.15 WS4 + Thread Trim 0.25 WS5 merged under D (Av 22.5 / 37.5 by SMV) · Side Seam 0.40 WS6 (E).
 * Performance: A history 1.05 (120 samples) · B 12 samples → OVL skill 0.90 · C history 1.10 on op2, no data on op4 → 1.0 ·
 * D history 0.80 (30 / 31 samples) · E no data → 1.0.
 * Style SMV 1.70 · Layout MP 5 · CL 1.70/6 · Workloads 0.30/0.36/0.40/0.3158/0.40 → bottleneck 0.40.
 * Actual 150 · Potential 3000/17 = 176.47 · Loss 26.47 (15 %) · Balance eff 85 % · Planned 120 · Line eff 68 %.
 * Predicted rates 195/183.33/120/160/150 → predicted bottleneck Drawcord (120/hr) · Predicted 120 × 0.95 = 114 · line eff 64.6 %.
 */
export const S3_MERGED_SUPPORT_PERFORMANCE: Scenario = {
  name: "S3 Hoodie — merged WS, support, performance",
  ops: [
    { seq: 1, name: "Hood Attach", mc: "OVL", smv: "0.60" },
    { seq: 2, name: "Kangaroo Pocket", mc: "SNLS", smv: "0.30" },
    { seq: 3, name: "Drawcord Insert", mc: "HELPER", smv: "0.15" },
    { seq: 4, name: "Thread Trim", mc: "HELPER", smv: "0.25" },
    { seq: 5, name: "Side Seam", mc: "OVL", smv: "0.40" },
  ],
  stations: [
    { no: 1, operator: "A", av: "60", assign: [1] },
    { no: 2, operator: "B", av: "60", assign: [1] },
    { no: 3, operator: "C", av: "60", supMin: "10", assign: [2], support: [{ seq: 4 }] },
    { no: 4, operator: "D", av: "22.5", assign: [3] },
    { no: 5, operator: "D", av: "37.5", assign: [4] },
    { no: 6, operator: "E", av: "60", assign: [5] },
  ],
  merges: [[4, 5]],
  plannedMP: "6", tolerancePct: "15", efficiencyPct: "80", target: null, nptPct: "5", mode: "minutes",
  history: [
    { operator: "A", seq: 1, perf: "1.05", n: 120 },
    { operator: "B", seq: 1, perf: "1.20", n: 12 },
    { operator: "C", seq: 2, perf: "1.10", n: 45 },
    { operator: "D", seq: 3, perf: "0.80", n: 30 },
    { operator: "D", seq: 4, perf: "0.80", n: 31 },
  ],
  skills: [{ operator: "B", mc: "OVL", perf: "0.90" }],
};

export const AUDIT_SCENARIOS: readonly Scenario[] = [S1_SIMPLE, S2_PARALLEL, S3_MERGED_SUPPORT_PERFORMANCE];

/** Converts a scenario into the engine's LayoutInput (plain numbers). */
export function toLayoutInput(s: Scenario): LayoutInput {
  const workstations: Workstation[] = s.stations.map((st) => ({
    id: `ws-${st.no}`,
    no: st.no,
    mcType: "",
    operator: st.operator,
    deviceId: "",
    avMin: Number(st.av),
    supMin: st.supMin === undefined ? 0 : Number(st.supMin),
    assignOps: st.assign.map((seq) => ({
      seq, manualSmv: st.assignM === undefined ? 0 : Number(st.assignM), groupId: null, supportPcs: 0, supportMin: 0,
    })),
    supportOps: (st.support ?? []).map((x) => ({
      seq: x.seq,
      manualSmv: st.supportM === undefined ? 0 : Number(st.supportM),
      groupId: null,
      supportPcs: x.pcs === undefined ? 0 : Number(x.pcs),
      supportMin: x.minutes === undefined ? 0 : Number(x.minutes),
    })),
    groups: { assign: [], support: [] },
  }));
  return {
    ob: s.ops.map((o) => ({ seq: o.seq, operation: o.name, mcType: o.mc, smv: Number(o.smv), dep: null })),
    workstations,
    mergeConfigs: s.merges.map((wsIds) => ({ id: null, wsIds })),
    settings: {
      plannedMP: Number(s.plannedMP),
      balanceTolerancePct: Number(s.tolerancePct),
      targetEfficiencyPct: Number(s.efficiencyPct),
      targetOutputPerHour: s.target === null ? null : Number(s.target),
      expectedNptPct: Number(s.nptPct),
      supportMode: s.mode,
    },
    performance: {
      operationHistory: s.history.map((h) => ({ operatorId: h.operator, seq: h.seq, performance: Number(h.perf), sampleCount: h.n })),
      machineSkills: s.skills.map((k) => ({ operatorId: k.operator, mcType: k.mc, performance: Number(k.perf) })),
    },
  };
}
