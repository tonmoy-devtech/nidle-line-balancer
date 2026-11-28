// ─── 29-formula verification cases ──────────────────────────────────────────
// For every formula: the hand derivation, the EXACT expected value (written by
// hand as a fraction), the engine's actual value, and the independent oracle's
// exact value. Used by formulaVerification.test.ts and by the audit report.

import { computeLayoutMetrics } from "../../layoutMetrics.ts";
import type { LayoutMetrics, OperationMetrics, WorkstationMetrics } from "../../../../types/pre-production/lineBalancing.types.ts";
import { S1_SIMPLE, S2_PARALLEL, S3_MERGED_SUPPORT_PERFORMANCE, toLayoutInput } from "./auditScenarios.ts";
import { Fraction, runOracle, type OracleResult, type Scenario } from "./exactOracle.ts";

export interface FormulaCheck {
  label: string;
  /** Hand-derived exact value, e.g. "1200/7" or "0.35". */
  expected: string;
  engine: number | null;
  oracle: Fraction | null;
}

export interface FormulaCase {
  id: string;
  name: string;
  unit: string;
  source: string;
  formula: string;
  manual: string;
  checks: FormulaCheck[];
}

/** Parses "a/b" or a decimal into an exact Fraction. */
export function exact(value: string): Fraction {
  const [n, d] = value.split("/");
  return d === undefined ? Fraction.of(value) : Fraction.of(n as string).div(Fraction.of(d));
}

// ── Engine + oracle runs ───────────────────────────────────────────────────
const S1_M: Scenario = {
  ...S1_SIMPLE,
  name: "S1 with WS6 section M-SMV 0.30",
  stations: S1_SIMPLE.stations.map((st) => (st.no === 6 ? { ...st, assignM: "0.30" } : st)),
};

const run = (s: Scenario): { m: LayoutMetrics; o: OracleResult } => ({ m: computeLayoutMetrics(toLayoutInput(s)), o: runOracle(s) });
const r1 = run(S1_SIMPLE);
const r1m = run(S1_M);
const r2 = run(S2_PARALLEL);
const r3 = run(S3_MERGED_SUPPORT_PERFORMANCE);

const op = (m: LayoutMetrics, seq: number): OperationMetrics => m.operations.find((o) => o.seq === seq) as OperationMetrics;
const st = (m: LayoutMetrics, no: number): WorkstationMetrics => m.workstations.find((w) => w.no === no) as WorkstationMetrics;
const entry = (m: LayoutMetrics, no: number, seq: number, role: "assign" | "support") =>
  st(m, no).entries.find((e) => e.seq === seq && e.role === role);
const oOp = (o: OracleResult, seq: number) => o.ops.get(seq);
const oSt = (o: OracleResult, no: number) => o.stations.get(no);
const frac = (n: bigint | null): Fraction | null => (n === null ? null : new Fraction(n));

export const FORMULA_CASES: readonly FormulaCase[] = [
  {
    id: "F1", name: "Style SMV", unit: "min/pc", source: "lineBalancingCalculations.ts › styleSmv",
    formula: "Σ valid OB SMV",
    manual: "S1: 0.35 + 0.40 + 0.30 + 0.45 + 0.50 + 0.20 + 0.20 = 2.40",
    checks: [{ label: "S1", expected: "2.40", engine: r1.m.kpis.styleSmv, oracle: r1.o.styleSmv }],
  },
  {
    id: "F2", name: "Effective SMV (section M-SMV)", unit: "min/pc", source: "workstationAllocation.ts › resolveSection → lineBalancingCalculations.ts › scaleSectionSmv",
    formula: "smv × M ÷ Σ section smv (when 0 < M ≤ Σ)",
    manual: "S1 WS6: Bottom Hem 0.20 + Sleeve Hem 0.20 = 0.40, M = 0.30 → each 0.20 × 0.30 / 0.40 = 0.15; Σ = 0.30; OB SMV stays 0.20",
    checks: [
      { label: "Bottom Hem eff", expected: "0.15", engine: entry(r1m.m, 6, 6, "assign")?.effectiveSmv ?? null, oracle: oSt(r1m.o, 6)?.effSmv.get("assign:6") ?? null },
      { label: "Σ section eff = M", expected: "0.30",
        engine: (entry(r1m.m, 6, 6, "assign")?.effectiveSmv ?? 0) + (entry(r1m.m, 6, 7, "assign")?.effectiveSmv ?? 0),
        oracle: (oSt(r1m.o, 6)?.effSmv.get("assign:6") as Fraction).add(oSt(r1m.o, 6)?.effSmv.get("assign:7") as Fraction) },
      { label: "OB SMV unchanged", expected: "0.20", engine: op(r1m.m, 6).smv, oracle: exact("0.20") },
    ],
  },
  {
    id: "F3", name: "Pitch time (CL)", unit: "min/pc", source: "lineBalancingCalculations.ts › pitchTime",
    formula: "Style SMV ÷ Planned MP",
    manual: "S1: 2.40 / 6 = 0.40 · S3: 1.70 / 6 = 17/60 = 0.28333",
    checks: [
      { label: "S1", expected: "0.40", engine: r1.m.kpis.pitchTime, oracle: r1.o.pitch },
      { label: "S3", expected: "17/60", engine: r3.m.kpis.pitchTime, oracle: r3.o.pitch },
    ],
  },
  {
    id: "F4", name: "Takt time", unit: "min/pc", source: "lineBalancingCalculations.ts › taktTime",
    formula: "60 ÷ target per hour",
    manual: "S1: 60 / 120 = 0.50 · S2: 60 / 160 = 0.375",
    checks: [
      { label: "S1", expected: "0.5", engine: r1.m.kpis.taktTime, oracle: r1.o.takt },
      { label: "S2", expected: "0.375", engine: r2.m.kpis.taktTime, oracle: r2.o.takt },
    ],
  },
  {
    id: "F5", name: "Minimum MP", unit: "persons", source: "lineBalancingCalculations.ts › minimumManpower",
    formula: "ceil(Style SMV × target ÷ (60 × Eff))",
    manual: "S1: 2.40 × 120 / (60 × 0.80) = 288 / 48 = 6.000 exactly → 6 (boundary) · S2: 2.40 × 160 / 51 = 7.529 → 8",
    checks: [
      { label: "S1 (exact integer)", expected: "6", engine: r1.m.kpis.minimumMP, oracle: frac(r1.o.minMP) },
      { label: "S2", expected: "8", engine: r2.m.kpis.minimumMP, oracle: frac(r2.o.minMP) },
    ],
  },
  {
    id: "F6", name: "UCL / LCL", unit: "min/pc", source: "lineBalancingCalculations.ts › controlLimits",
    formula: "CL × (1 ± tolerance)",
    manual: "S1: 0.40 × 1.10 = 0.44, 0.40 × 0.90 = 0.36 · S3: 17/60 × 1.15 = 0.325833, × 0.85 = 0.240833",
    checks: [
      { label: "S1 UCL", expected: "0.44", engine: r1.m.kpis.ucl, oracle: r1.o.ucl },
      { label: "S1 LCL", expected: "0.36", engine: r1.m.kpis.lcl, oracle: r1.o.lcl },
      { label: "S3 UCL", expected: "391/1200", engine: r3.m.kpis.ucl, oracle: r3.o.ucl },
      { label: "S3 LCL", expected: "289/1200", engine: r3.m.kpis.lcl, oracle: r3.o.lcl },
    ],
  },
  {
    id: "F7", name: "Support budget", unit: "min/hr", source: "workstationAllocation.ts › allocateWorkstation",
    formula: "minutes: ws.supMin if > 0 else Σ ref.supportMin · PCS: Σ pcs × effSMV",
    manual: "S3 WS3 reserves supMin = 10 → budget 10",
    checks: [{ label: "S3 WS3", expected: "10", engine: st(r3.m, 3).supportBudget, oracle: oSt(r3.o, 3)?.budget ?? null }],
  },
  {
    id: "F8", name: "Assign capacity", unit: "min/hr", source: "workstationAllocation.ts › allocateWorkstation",
    formula: "max(0, Av − support budget)",
    manual: "S3 WS3: 60 − 10 = 50 · S1 WS1: 60 − 0 = 60",
    checks: [
      { label: "S3 WS3", expected: "50", engine: st(r3.m, 3).assignCapacity, oracle: oSt(r3.o, 3)?.capacity ?? null },
      { label: "S1 WS1", expected: "60", engine: st(r1.m, 1).assignCapacity, oracle: oSt(r1.o, 1)?.capacity ?? null },
    ],
  },
  {
    id: "F9", name: "Assigned allocation", unit: "min/hr", source: "workstationAllocation.ts › allocateWorkstation",
    formula: "capacity × effSMV ÷ Σ effSMV (assign section)",
    manual: "S1 WS6: 60 × 0.20 / 0.40 = 30 · S3 WS4 (merged member, Av 22.5): 22.5 × 0.15 / 0.15 = 22.5",
    checks: [
      { label: "S1 Bottom Hem", expected: "30", engine: entry(r1.m, 6, 6, "assign")?.allocatedMinutes ?? null, oracle: oOp(r1.o, 6)?.allocated ?? null },
      { label: "S3 Drawcord", expected: "22.5", engine: entry(r3.m, 4, 3, "assign")?.allocatedMinutes ?? null, oracle: oOp(r3.o, 3)?.allocated ?? null },
    ],
  },
  {
    id: "F10", name: "Support allocation", unit: "min/hr", source: "workstationAllocation.ts › allocateWorkstation",
    formula: "minutes: budget × effSMV share (or ref.supportMin) · PCS: pcs × effSMV",
    manual: "S3: WS3 gives its whole 10-min budget to its only support op (Thread Trim) → 10",
    checks: [{ label: "S3 Thread Trim from WS3", expected: "10", engine: entry(r3.m, 3, 4, "support")?.allocatedMinutes ?? null, oracle: exact("10") }],
  },
  {
    id: "F11", name: "Operation rate", unit: "pcs/hr", source: "layoutMetrics.ts › computeLayoutMetrics (Σ entry.rate)",
    formula: "Σ over WS of allocated ÷ effSMV",
    manual: "S2 Sleeve Attach: 60/0.70 + 60/0.70 = 1200/7 = 171.43 · S3 Thread Trim: 37.5/0.25 + 10/0.25 = 150 + 40 = 190",
    checks: [
      { label: "S2 Sleeve Attach", expected: "1200/7", engine: op(r2.m, 4).rate, oracle: oOp(r2.o, 4)?.rate ?? null },
      { label: "S3 Thread Trim", expected: "190", engine: op(r3.m, 4).rate, oracle: oOp(r3.o, 4)?.rate ?? null },
    ],
  },
  {
    id: "F12", name: "Operation workload", unit: "min/pc", source: "lineBalancingCalculations.ts › workloadFromRate",
    formula: "60 ÷ rate",
    manual: "S2 Sleeve Attach: 60 / (1200/7) = 0.35 · S3 Thread Trim: 60 / 190 = 6/19 = 0.315789",
    checks: [
      { label: "S2 Sleeve Attach", expected: "0.35", engine: op(r2.m, 4).workload, oracle: oOp(r2.o, 4)?.workload ?? null },
      { label: "S3 Thread Trim", expected: "6/19", engine: op(r3.m, 4).workload, oracle: oOp(r3.o, 4)?.workload ?? null },
    ],
  },
  {
    id: "F13", name: "A.MAN", unit: "persons", source: "lineBalancingCalculations.ts › allocatedManpower",
    formula: "(assigned + support minutes) ÷ 60",
    manual: "S3 Thread Trim: (37.5 + 10) / 60 = 19/24 = 0.79167 · S3 Σ A.MAN = 2 + 50/60 + 22.5/60 + 47.5/60 + 1 = 5",
    checks: [
      { label: "S3 Thread Trim", expected: "19/24", engine: op(r3.m, 4).aMan, oracle: oOp(r3.o, 4)?.aMan ?? null },
      { label: "S3 Σ A.MAN", expected: "5", engine: r3.m.kpis.totalAMan, oracle: r3.o.totalAMan },
    ],
  },
  {
    id: "F14", name: "R.MAN", unit: "persons", source: "lineBalancingCalculations.ts › requiredManpower",
    formula: "OB SMV ÷ CL",
    manual: "S2 Collar Attach: 0.55 / 0.30 = 11/6 = 1.8333 · S2 Σ R.MAN = 2.40 / 0.30 = 8",
    checks: [
      { label: "S2 Collar Attach", expected: "11/6", engine: op(r2.m, 2).rMan, oracle: oOp(r2.o, 2)?.rMan ?? null },
      { label: "S2 Σ R.MAN", expected: "8", engine: r2.m.kpis.totalRMan, oracle: r2.o.totalRMan },
    ],
  },
  {
    id: "F15", name: "Manpower gap", unit: "persons", source: "lineBalancingCalculations.ts › manpowerGap",
    formula: "A.MAN − R.MAN",
    manual: "S2 Collar: 2 − 11/6 = +1/6 (over) · S2 Sleeve: 2 − 0.70/0.30 = 2 − 7/3 = −1/3 (short)",
    checks: [
      { label: "S2 Collar Attach", expected: "1/6", engine: op(r2.m, 2).manpowerGap, oracle: oOp(r2.o, 2)?.gap ?? null },
      { label: "S2 Sleeve Attach", expected: "-1/3", engine: op(r2.m, 4).manpowerGap, oracle: oOp(r2.o, 4)?.gap ?? null },
    ],
  },
  {
    id: "F16", name: "Layout MP (positions)", unit: "persons", source: "layoutMetrics.ts › computeLayoutMetrics (units)",
    formula: "Σ unit Av ÷ 60 over active units (merged group = one unit)",
    manual: "S3: WS1 + WS2 + WS3 + (WS4 22.5 + WS5 37.5 = 60) + WS6 = 5 · S2: 8 standalone WS = 8",
    checks: [
      { label: "S3", expected: "5", engine: r3.m.kpis.layoutMP, oracle: r3.o.layoutMP },
      { label: "S2", expected: "8", engine: r2.m.kpis.layoutMP, oracle: r2.o.layoutMP },
    ],
  },
  {
    id: "F17", name: "Distinct operators", unit: "persons", source: "layoutMetrics.ts › computeLayoutMetrics",
    formula: "count of unique operators over active units",
    manual: "S3: A, B, C, D (WS4+WS5), E = 5",
    checks: [{ label: "S3", expected: "5", engine: r3.m.kpis.distinctOperators, oracle: exact(String(r3.o.distinctOperators)) }],
  },
  {
    id: "F18", name: "Workstation load", unit: "min/pc", source: "layoutMetrics.ts › weightedLoad",
    formula: "Σ (allocated × op workload) ÷ Av",
    manual: "S3 WS3: (50 × 0.36 + 10 × 6/19) / 60 = (18 + 60/19) / 60 = 67/190 = 0.35263 · S1 WS6: (30 × 0.40 + 30 × 0.40) / 60 = 0.40",
    checks: [
      { label: "S3 WS3", expected: "67/190", engine: st(r3.m, 3).load, oracle: oSt(r3.o, 3)?.load ?? null },
      { label: "S1 WS6", expected: "0.40", engine: st(r1.m, 6).load, oracle: oSt(r1.o, 6)?.load ?? null },
    ],
  },
  {
    id: "F19", name: "Merged group load", unit: "min/pc", source: "workstationMerge.ts › mergedGroupLoad",
    formula: "Σ (member load × member Av) ÷ 60",
    manual: "S3 WS4+WS5: (0.40 × 22.5 + 6/19 × 37.5) / 60 = (9 + 225/19) / 60 = 33/95 = 0.34737",
    checks: [{ label: "S3 WS4+5", expected: "33/95", engine: r3.m.units.find((u) => u.kind === "merged")?.load ?? null, oracle: r3.o.mergedLoads.get("4,5") ?? null }],
  },
  {
    id: "F20", name: "Bottleneck workload", unit: "min/pc", source: "layoutMetrics.ts › maxOrNull",
    formula: "max op workload",
    manual: "S2: max(0.30, 0.275, 0.25, 0.35, 0.30) = 0.35 · S3: max(0.30, 0.36, 0.40, 0.3158, 0.40) = 0.40",
    checks: [
      { label: "S2", expected: "0.35", engine: r2.m.kpis.bottleneckWorkload, oracle: r2.o.bottleneck },
      { label: "S3", expected: "0.40", engine: r3.m.kpis.bottleneckWorkload, oracle: r3.o.bottleneck },
    ],
  },
  {
    id: "F21", name: "Potential output", unit: "pcs/hr", source: "lineBalancingCalculations.ts › potentialOutput",
    formula: "Layout MP × 60 ÷ effective work content",
    manual: "S3: 5 × 60 / 1.70 = 3000/17 = 176.47 · S1: 6 × 60 / 2.40 = 150",
    checks: [
      { label: "S3", expected: "3000/17", engine: r3.m.kpis.potentialOutput, oracle: r3.o.potential },
      { label: "S1", expected: "150", engine: r1.m.kpis.potentialOutput, oracle: r1.o.potential },
    ],
  },
  {
    id: "F22", name: "Standard-pace output", unit: "pcs/hr", source: "lineBalancingCalculations.ts › standardPaceOutput",
    formula: "60 ÷ bottleneck workload",
    manual: "S2: 60 / 0.35 = 1200/7 = 171.43 · S3: 60 / 0.40 = 150",
    checks: [
      { label: "S2", expected: "1200/7", engine: r2.m.kpis.standardPaceOutput, oracle: r2.o.actual },
      { label: "S3", expected: "150", engine: r3.m.kpis.standardPaceOutput, oracle: r3.o.actual },
    ],
  },
  {
    id: "F23", name: "Balancing loss", unit: "pcs/hr, %", source: "lineBalancingCalculations.ts › balancingLoss",
    formula: "Potential − Actual; % = loss ÷ Potential × 100",
    manual: "S2: 200 − 1200/7 = 200/7 = 28.57 pcs/hr; (200/7) / 200 = 1/7 = 14.286 %",
    checks: [
      { label: "S2 loss", expected: "200/7", engine: r2.m.kpis.balancingLoss, oracle: r2.o.loss },
      { label: "S2 loss %", expected: "100/7", engine: r2.m.kpis.balancingLossPct, oracle: r2.o.lossPct },
    ],
  },
  {
    id: "F24", name: "Balance efficiency", unit: "%", source: "lineBalancingCalculations.ts › balanceEfficiency",
    formula: "Actual ÷ Potential × 100",
    manual: "S3: 150 / (3000/17) = 0.85 → 85 % · S2: (1200/7) / 200 = 6/7 → 85.714 %",
    checks: [
      { label: "S3", expected: "85", engine: r3.m.kpis.balanceEfficiencyPct, oracle: r3.o.balanceEff },
      { label: "S2", expected: "600/7", engine: r2.m.kpis.balanceEfficiencyPct, oracle: r2.o.balanceEff },
    ],
  },
  {
    id: "F25", name: "Planned output", unit: "pcs/hr", source: "lineBalancingCalculations.ts › plannedOutput",
    formula: "Actual × target efficiency",
    manual: "S2: 1200/7 × 0.85 = 1020/7 = 145.71 · S1: 120 × 0.80 = 96",
    checks: [
      { label: "S2", expected: "1020/7", engine: r2.m.kpis.plannedOutput, oracle: r2.o.planned },
      { label: "S1", expected: "96", engine: r1.m.kpis.plannedOutput, oracle: r1.o.planned },
    ],
  },
  {
    id: "F26", name: "Line efficiency (IE)", unit: "%", source: "lineBalancingCalculations.ts › lineEfficiency",
    formula: "output × Style SMV ÷ (Layout MP × 60) × 100",
    manual: "S2 planned: (1020/7 × 2.40) / (8 × 60) × 100 = 510/7 = 72.857 % · S3 predicted: 114 × 1.70 / 300 × 100 = 64.6 %",
    checks: [
      { label: "S2 planned", expected: "510/7", engine: r2.m.kpis.plannedLineEfficiencyPct, oracle: r2.o.plannedLineEff },
      { label: "S3 predicted", expected: "64.6", engine: r3.m.kpis.predictedLineEfficiencyPct, oracle: r3.o.predictedLineEff },
    ],
  },
  {
    id: "F27", name: "Operator performance", unit: "ratio", source: "operatorPerformance.ts › resolvePerformance",
    formula: "history (≥ 30 samples) → machine-type skill → 1.0",
    manual: "S3 A on Hood: 120 samples → history 1.05 · B on Hood: 12 samples → OVL skill 0.90 · E: no data → 1.0",
    checks: [
      { label: "S3 A (history)", expected: "1.05", engine: entry(r3.m, 1, 1, "assign")?.performance.performance ?? null, oracle: oSt(r3.o, 1)?.perf.get("assign:1")?.perf ?? null },
      { label: "S3 B (machineSkill)", expected: "0.90", engine: entry(r3.m, 2, 1, "assign")?.performance.performance ?? null, oracle: oSt(r3.o, 2)?.perf.get("assign:1")?.perf ?? null },
      { label: "S3 E (standard)", expected: "1", engine: entry(r3.m, 6, 5, "assign")?.performance.performance ?? null, oracle: oSt(r3.o, 6)?.perf.get("assign:5")?.perf ?? null },
    ],
  },
  {
    id: "F28", name: "Predicted operation rate", unit: "pcs/hr", source: "layoutMetrics.ts › computeLayoutMetrics (Σ entry.predictedRate)",
    formula: "Σ allocated × performance ÷ effSMV",
    manual: "S3 Hood: 60 × 1.05 / 0.60 + 60 × 0.90 / 0.60 = 105 + 90 = 195 · Thread Trim: 37.5 × 0.80 / 0.25 + 10 × 1.0 / 0.25 = 120 + 40 = 160",
    checks: [
      { label: "S3 Hood Attach", expected: "195", engine: op(r3.m, 1).predictedRate, oracle: oOp(r3.o, 1)?.predictedRate ?? null },
      { label: "S3 Thread Trim", expected: "160", engine: op(r3.m, 4).predictedRate, oracle: oOp(r3.o, 4)?.predictedRate ?? null },
    ],
  },
  {
    id: "F29", name: "Predicted output", unit: "pcs/hr", source: "lineBalancingCalculations.ts › predictedOutput",
    formula: "60 ÷ predicted bottleneck × (1 − NPT%)",
    manual: "S3: Drawcord predicted rate 22.5 × 0.80 / 0.15 = 120 (slowest) → 120 × (1 − 0.05) = 114",
    checks: [{ label: "S3", expected: "114", engine: r3.m.kpis.predictedOutput, oracle: r3.o.predicted }],
  },
];

export const AUDIT_RUNS = { r1, r1m, r2, r3 } as const;
