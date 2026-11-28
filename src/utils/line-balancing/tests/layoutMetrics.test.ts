// End-to-end tests of computeLayoutMetrics — every expected number comes from
// the approved Phase 1 specification worked examples.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeLayoutMetrics } from "../layoutMetrics.ts";
import type { LayoutInput, LayoutMetrics } from "../../../types/pre-production/lineBalancing.types.ts";
import {
  assertClose,
  baseLayout,
  codes,
  hasWarning,
  mergedLayout,
  op,
  ref,
  supportLayout,
  ws,
} from "./lineBalancingFixtures.ts";

const opBySeq = (m: LayoutMetrics, seq: number) => {
  const found = m.operations.find((o) => o.seq === seq);
  assert.ok(found, `operation ${seq} missing`);
  return found;
};
const wsByNo = (m: LayoutMetrics, no: number) => {
  const found = m.workstations.find((w) => w.no === no);
  assert.ok(found, `WS${no} missing`);
  return found;
};
const POTENTIAL_5 = (5 * 60) / 1.4; // 214.2857…

describe("Base 5-operation example (F1–F26)", () => {
  const m = computeLayoutMetrics(baseLayout());
  const k = m.kpis;

  it("F1 Style SMV 1.40; effective work content 1.40 (no M-SMV)", () => {
    assertClose(k.styleSmv, 1.4);
    assertClose(k.effectiveStyleSmv, 1.4);
  });
  it("F3–F6 CL 0.28, takt 0.3529, minimum MP 5, UCL 0.308, LCL 0.252", () => {
    assertClose(k.pitchTime, 0.28);
    assertClose(k.taktTime, 60 / 170);
    assert.equal(k.minimumMP, 5);
    assertClose(k.ucl, 0.308);
    assertClose(k.lcl, 0.252);
  });
  it("F9 allocated minutes: op4 24, op5 36, op2 60 + 60", () => {
    assertClose(opBySeq(m, 4).allocatedMinutes, 24);
    assertClose(opBySeq(m, 5).allocatedMinutes, 36);
    assertClose(opBySeq(m, 2).allocatedMinutes, 120);
    assert.deepEqual(opBySeq(m, 2).assignedWsNos, [2, 3]);
  });
  it("F11/F12 rates and workloads: op2 200/hr → 0.30 (split op), op3–op5 0.25", () => {
    assertClose(opBySeq(m, 1).rate, 200);
    assertClose(opBySeq(m, 2).rate, 200);
    assertClose(opBySeq(m, 2).workload, 0.3);
    assertClose(opBySeq(m, 1).workload, 0.3);
    for (const seq of [3, 4, 5]) assertClose(opBySeq(m, seq).workload, 0.25, `op${seq}`);
  });
  it("F13 A.MAN 1.0 / 2.0 / 1.0 / 0.4 / 0.6, Σ = 5 (v3 shows 6)", () => {
    [1, 2, 1, 0.4, 0.6].forEach((v, i) => assertClose(opBySeq(m, i + 1).aMan, v, `op${i + 1}`));
    assertClose(k.totalAMan, 5);
  });
  it("F14/F15 R.MAN = SMV / 0.28 and gap = A.MAN − R.MAN; Σ R.MAN = planned MP", () => {
    assertClose(opBySeq(m, 1).rMan, 0.3 / 0.28);
    assertClose(opBySeq(m, 2).rMan, 0.6 / 0.28);
    assertClose(opBySeq(m, 2).manpowerGap, 2 - 0.6 / 0.28);
    assertClose(opBySeq(m, 3).manpowerGap, 1 - 0.25 / 0.28);
    assertClose(k.totalRMan, 5);
  });
  it("F16/F17 layout MP 5, distinct operators 5, no unstaffed positions", () => {
    assertClose(k.layoutMP, 5);
    assert.equal(k.distinctOperators, 5);
    assert.equal(k.unstaffedPositions, 0);
  });
  it("F18 WS loads 0.30 / 0.30 / 0.30 / 0.25 / 0.25", () => {
    [0.3, 0.3, 0.3, 0.25, 0.25].forEach((v, i) => assertClose(wsByNo(m, i + 1).load, v, `WS${i + 1}`));
  });
  it("F20 bottleneck 0.30 at op1 and op2", () => {
    assertClose(k.bottleneckWorkload, 0.3);
    assert.deepEqual(k.bottleneckSeqs, [1, 2]);
  });
  it("F21–F24 Potential 214.29, Actual 200, Loss 14.29 (6.67 %), Balance efficiency 93.33 %", () => {
    assertClose(k.potentialOutput, POTENTIAL_5);
    assertClose(k.standardPaceOutput, 200);
    assertClose(k.balancingLoss, POTENTIAL_5 - 200);
    assertClose(k.balancingLossPct, 100 / 15);
    assertClose(k.balanceEfficiencyPct, 1400 / 15);
  });
  it("F25/F26 Planned output 170, planned line efficiency 79.33 %", () => {
    assertClose(k.plannedOutput, 170);
    assertClose(k.plannedLineEfficiencyPct, (238 / 300) * 100);
  });
  it("no performance data + NPT 0 → predicted output = actual (200)", () => {
    assertClose(k.predictedOutput, 200);
    assertClose(k.predictedLineEfficiencyPct, 1400 / 15);
  });
  it("control status: op1/op2 within, op3–op5 under LCL (info only), no errors", () => {
    assert.equal(opBySeq(m, 1).controlStatus, "within");
    assert.equal(opBySeq(m, 4).controlStatus, "under");
    assert.ok(hasWarning(m.warnings, "UNDER_LCL", { seq: 3 }));
    assert.equal(m.warnings.filter((w) => w.severity === "error").length, 0);
  });
  it("counts assigned / unassigned operations", () => {
    assert.equal(k.assignedOperationCount, 5);
    assert.equal(k.unassignedOperationCount, 0);
  });
});

describe("Support time (F7–F10) through the full engine", () => {
  it("Minutes mode: WS4 gives 15 min to op5 → op3 0.3333 (new bottleneck), Actual 180, Loss 16 %", () => {
    const m = computeLayoutMetrics(supportLayout({ supMin: 15 }, ref(5)));
    const k = m.kpis;
    assertClose(opBySeq(m, 3).workload, 0.25 * 60 / 45);
    assertClose(opBySeq(m, 5).workload, 60 / (36 / 0.15 + 15 / 0.15));
    assertClose(opBySeq(m, 3).aMan, 0.75);
    assertClose(opBySeq(m, 5).aMan, 0.85);
    assertClose(k.totalAMan, 5, "Σ A.MAN = operators");
    assert.deepEqual(k.bottleneckSeqs, [3]);
    assertClose(k.standardPaceOutput, 180);
    assertClose(k.potentialOutput, POTENTIAL_5);
    assertClose(k.balancingLoss, POTENTIAL_5 - 180);
    assertClose(k.balancingLossPct, 16);
    assertClose(k.balanceEfficiencyPct, 84);
    assert.equal(opBySeq(m, 3).controlStatus, "over");
    assert.ok(hasWarning(m.warnings, "OVER_UCL", { seq: 3 }));
    assert.deepEqual(opBySeq(m, 5).supportWsNos, [4]);
  });
  it("supMin 0 + ref.supportMin 15 gives the same result (no double count)", () => {
    const viaWs = computeLayoutMetrics(supportLayout({ supMin: 15 }, ref(5))).kpis;
    const viaRef = computeLayoutMetrics(supportLayout({ supMin: 0 }, ref(5, { supportMin: 15 }))).kpis;
    assertClose(viaRef.standardPaceOutput, viaWs.standardPaceOutput ?? Number.NaN);
    assertClose(viaRef.totalAMan, 5);
  });
  it("PCS mode: 40 pcs × 0.15 = 6 min → op3 0.2778, op5 0.2143, Σ A.MAN 5", () => {
    const layout = supportLayout({}, ref(5, { supportPcs: 40 }));
    layout.settings.supportMode = "pcs";
    const m = computeLayoutMetrics(layout);
    assertClose(opBySeq(m, 3).workload, 60 / 216);
    assertClose(opBySeq(m, 5).workload, 60 / 280);
    assertClose(opBySeq(m, 3).aMan, 0.9);
    assertClose(opBySeq(m, 5).aMan, 0.7);
    assertClose(m.kpis.totalAMan, 5);
    assertClose(m.kpis.standardPaceOutput, 200, "op1/op2 still limit the line");
  });
});

describe("Merged workstations (F16, F19)", () => {
  const m = computeLayoutMetrics(mergedLayout());
  const k = m.kpis;

  it("WS6+WS7 with one operator: group load 0.40 (v3 chart shows 0.80)", () => {
    const unit = m.units.find((u) => u.kind === "merged");
    assert.ok(unit);
    assertClose(unit.load, 0.4);
    assertClose(unit.availableMinutes, 60);
    assertClose(unit.positions, 1);
  });
  it("counts ONE position and ONE operator (v3 counts 2), no duplicate-operator error", () => {
    assertClose(k.layoutMP, 1);
    assert.equal(k.distinctOperators, 1);
    assert.ok(!hasWarning(m.warnings, "DUPLICATE_OPERATOR"));
  });
  it("member WS have no individual control status; ops get 0.5 A.MAN each (Σ 1)", () => {
    assert.equal(wsByNo(m, 6).controlStatus, null);
    assertClose(opBySeq(m, 6).aMan, 0.5);
    assertClose(k.totalAMan, 1);
  });
  it("one operator doing 0.40 min of work → Actual 150 = Potential 150, loss 0", () => {
    assertClose(k.standardPaceOutput, 150);
    assertClose(k.potentialOutput, 150);
    assertClose(k.balancingLoss, 0);
    assertClose(k.balanceEfficiencyPct, 100);
  });
  it("member Av not summing to 60 is flagged", () => {
    const bad = computeLayoutMetrics(mergedLayout(30, 40));
    assert.ok(hasWarning(bad.warnings, "MERGED_AV_NOT_60", { wsNo: 6 }));
  });
  it("different operators inside one merged group are flagged", () => {
    const layout = mergedLayout();
    (layout.workstations[1] as { operator: string }).operator = "Rahim";
    const result = computeLayoutMetrics(layout);
    assert.ok(hasWarning(result.warnings, "MERGED_OPERATOR_MISMATCH", { wsNo: 6 }));
    assert.equal(result.kpis.distinctOperators, 1, "the group is still one position");
  });
});

describe("M-SMV through the full engine (Q1 + effective balance basis)", () => {
  it("WS5 M 0.20: op4/op5 workload 0.20, effective work content 1.35, Potential 222.22, Loss 10 %", () => {
    const layout = baseLayout();
    layout.workstations[4] = ws(5, { assign: [ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.2 })] });
    const m = computeLayoutMetrics(layout);
    const k = m.kpis;
    assertClose(opBySeq(m, 4).workload, 0.2);
    assertClose(opBySeq(m, 5).workload, 0.2);
    assertClose(opBySeq(m, 4).effectiveWorkContent, 0.08);
    assertClose(k.styleSmv, 1.4, "Style SMV stays on the OB standard");
    assertClose(k.effectiveStyleSmv, 1.35);
    assertClose(k.potentialOutput, 300 / 1.35);
    assertClose(k.standardPaceOutput, 200);
    assertClose(k.balancingLossPct, 10);
    assertClose(opBySeq(m, 4).rMan, 0.1 / 0.28, "R.MAN keeps the OB SMV");
    assertClose(k.plannedLineEfficiencyPct, (238 / 300) * 100, "line efficiency keeps the OB SMV");
  });
  it("Actual never exceeds Potential, even when M-SMV removes the old bottleneck", () => {
    const layout = baseLayout();
    layout.workstations[0] = ws(1, { assign: [ref(1, { manualSmv: 0.2 })] });
    layout.workstations[1] = ws(2, { assign: [ref(2, { manualSmv: 0.2 })] });
    layout.workstations[2] = ws(3, { assign: [ref(2, { manualSmv: 0.2 })] });
    const k = computeLayoutMetrics(layout).kpis;
    assertClose(k.standardPaceOutput, 240, "bottleneck is now 0.25");
    // op1 0.20 + op2 0.20 (120 min ÷ 600 pcs) + op3 0.25 + op4 0.10 + op5 0.15
    assertClose(k.effectiveStyleSmv, 0.9);
    assertClose(k.potentialOutput, 300 / 0.9, "333.33 — with the OB basis it would be 214.29 < Actual");
    assert.ok((k.standardPaceOutput ?? 0) <= (k.potentialOutput ?? 0));
    assertClose(k.balanceEfficiencyPct, 72);
    assert.ok((k.balancingLoss ?? -1) >= 0);
  });
});

describe("Operator performance (F27–F29, rules Q3/Q4)", () => {
  function performanceLayout(nptPct: number): LayoutInput {
    const layout = baseLayout();
    layout.settings.expectedNptPct = nptPct;
    layout.performance = {
      operationHistory: [
        { operatorId: "OP1", seq: 1, performance: 1.1, sampleCount: 40 },
        { operatorId: "OP2", seq: 2, performance: 0.9, sampleCount: 35 },
        { operatorId: "OP3", seq: 2, performance: 0.95, sampleCount: 30 },
        { operatorId: "OP5", seq: 4, performance: 0.8, sampleCount: 50 },
        { operatorId: "OP5", seq: 5, performance: 0.8, sampleCount: 50 },
      ],
      machineSkills: [{ operatorId: "OP4", mcType: "FL", performance: 1.0 }],
    };
    return layout;
  }

  it("predicted rates 220 / 185 / 240 / 192 / 192; op2 pools parallel stations", () => {
    const m = computeLayoutMetrics(performanceLayout(0));
    [220, 185, 240, 192, 192].forEach((v, i) => assertClose(opBySeq(m, i + 1).predictedRate, v, `op${i + 1}`));
    assertClose(m.kpis.predictedBottleneckWorkload, 60 / 185);
  });
  it("exactly 30 samples counts as history; source and sample count are exposed", () => {
    const m = computeLayoutMetrics(performanceLayout(0));
    const entry = wsByNo(m, 3).entries[0];
    assert.deepEqual(entry?.performance, { performance: 0.95, source: "history", sampleCount: 30 });
    assert.equal(wsByNo(m, 4).entries[0]?.performance.source, "machineSkill");
  });
  it("NPT 5 %: predicted output 185 × 0.95 = 175.75; line efficiency 82.02 %", () => {
    const k = computeLayoutMetrics(performanceLayout(5)).kpis;
    assertClose(k.predictedOutput, 175.75);
    assertClose(k.predictedLineEfficiencyPct, ((175.75 * 1.4) / 300) * 100);
  });
  it("NPT is deducted only from predicted output (actual/planned unchanged)", () => {
    const k = computeLayoutMetrics(performanceLayout(5)).kpis;
    assertClose(k.standardPaceOutput, 200);
    assertClose(k.plannedOutput, 170);
    assertClose(k.balanceEfficiencyPct, 1400 / 15);
  });
  it("invalid NPT falls back to 0 with a warning", () => {
    const m = computeLayoutMetrics(performanceLayout(120));
    assert.ok(hasWarning(m.warnings, "INVALID_NPT"));
    assertClose(m.kpis.predictedOutput, 185);
  });
  it("an unstaffed WS uses standard performance and is reported", () => {
    const layout = performanceLayout(0);
    layout.workstations[0] = ws(1, { assign: [ref(1)], operator: "" });
    const m = computeLayoutMetrics(layout);
    assert.equal(wsByNo(m, 1).entries[0]?.performance.source, "standard");
    assertClose(opBySeq(m, 1).predictedRate, 200);
    assert.equal(m.kpis.unstaffedPositions, 1);
    assert.equal(m.kpis.distinctOperators, 4);
    assertClose(m.kpis.layoutMP, 5, "positions do not need operator names");
    assert.ok(hasWarning(m.warnings, "UNSTAFFED_POSITION", { wsNo: 1 }));
  });
});

describe("Planned MP vs Layout MP (rule Q2)", () => {
  it("planned 6, layout 5: CL uses 6, Potential uses 5 (214.29), unused MP is reported", () => {
    const layout = baseLayout();
    layout.settings.plannedMP = 6;
    const m = computeLayoutMetrics(layout);
    assertClose(m.kpis.plannedMP, 6);
    assertClose(m.kpis.layoutMP, 5);
    assertClose(m.kpis.pitchTime, 1.4 / 6);
    assertClose(m.kpis.totalRMan, 6);
    assertClose(m.kpis.potentialOutput, POTENTIAL_5);
    assert.ok(hasWarning(m.warnings, "UNUSED_PLANNED_MP"));
  });
});

describe("Operator availability and duplicates", () => {
  it("an absent operator is an error", () => {
    const m = computeLayoutMetrics(baseLayout({ availableOperatorIds: ["OP1", "OP2", "OP4", "OP5"] }));
    assert.ok(hasWarning(m.warnings, "OPERATOR_UNAVAILABLE", { operatorId: "OP3" }));
  });
  it("availability is not checked when unknown (null)", () => {
    const m = computeLayoutMetrics(baseLayout({ availableOperatorIds: null }));
    assert.ok(!hasWarning(m.warnings, "OPERATOR_UNAVAILABLE"));
  });
  it("one operator on two positions is an error and counted once", () => {
    const layout = baseLayout();
    layout.workstations[3] = ws(4, { assign: [ref(3)], operator: "OP1" });
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "DUPLICATE_OPERATOR", { operatorId: "OP1" }));
    assert.equal(m.kpis.distinctOperators, 4);
  });
});

describe("Missing, zero and invalid inputs", () => {
  it("an unassigned operation blocks Actual / Loss but not Potential", () => {
    const layout = baseLayout();
    layout.workstations.splice(3, 1); // remove WS4 → op3 unassigned
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "UNASSIGNED_OPERATION", { seq: 3 }));
    assert.equal(m.kpis.bottleneckWorkload, null);
    assert.equal(m.kpis.standardPaceOutput, null);
    assert.equal(m.kpis.balancingLoss, null);
    assert.equal(m.kpis.predictedOutput, null);
    assertClose(m.kpis.layoutMP, 4);
    assertClose(m.kpis.potentialOutput, (4 * 60) / 1.4);
    assert.equal(m.kpis.unassignedOperationCount, 1);
  });
  it("an operation that receives 0 minutes is an error", () => {
    const layout = baseLayout();
    layout.workstations[3] = ws(4, { assign: [ref(3)], supMin: 60, support: [ref(5)] });
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "ZERO_ALLOCATION", { seq: 3 }));
    assert.equal(m.kpis.standardPaceOutput, null);
  });
  it("invalid SMV ops are excluded from Style SMV and reported", () => {
    const layout = baseLayout();
    layout.ob.push(op(6, "Broken", "SNLS", Number.NaN), op(7, "Negative", "SNLS", -0.2), op(8, "Zero", "SNLS", 0));
    const m = computeLayoutMetrics(layout);
    assertClose(m.kpis.styleSmv, 1.4);
    assert.equal(codes(m.warnings).filter((c) => c === "INVALID_SMV").length, 3);
    assert.equal(opBySeq(m, 6).smv, null);
    assertClose(m.kpis.standardPaceOutput, 200, "invalid ops do not block the line");
  });
  it("duplicate sequence numbers keep the first operation", () => {
    const layout = baseLayout();
    layout.ob.push(op(1, "Duplicate", "OVL", 9));
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "DUPLICATE_SEQUENCE", { seq: 1 }));
    assertClose(m.kpis.styleSmv, 1.4);
  });
  it("empty OB and no workstations → zeros / nulls, never NaN or a throw", () => {
    const m = computeLayoutMetrics({ ob: [], workstations: [], settings: baseLayout().settings });
    assert.ok(hasWarning(m.warnings, "EMPTY_OB"));
    assert.equal(m.kpis.styleSmv, 0);
    assert.equal(m.kpis.layoutMP, 0);
    assert.equal(m.kpis.pitchTime, null);
    assert.equal(m.kpis.potentialOutput, null);
    assert.equal(m.kpis.standardPaceOutput, null);
    for (const value of Object.values(m.kpis)) {
      if (typeof value === "number") assert.ok(Number.isFinite(value), "no NaN / Infinity in KPIs");
    }
  });
  it("planned MP 0 → CL, limits, R.MAN are null with a warning; outputs still work", () => {
    const layout = baseLayout();
    layout.settings.plannedMP = 0;
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "INVALID_PLANNED_MP"));
    assert.equal(m.kpis.pitchTime, null);
    assert.equal(m.kpis.ucl, null);
    assert.equal(m.kpis.totalRMan, null);
    assert.equal(opBySeq(m, 1).rMan, null);
    assertClose(m.kpis.standardPaceOutput, 200);
  });
  it("tolerance 100, efficiency 0 and target −5 are rejected with warnings", () => {
    const layout = baseLayout();
    layout.settings.balanceTolerancePct = 100;
    layout.settings.targetEfficiencyPct = 0;
    layout.settings.targetOutputPerHour = -5;
    const m = computeLayoutMetrics(layout);
    for (const code of ["INVALID_TOLERANCE", "INVALID_EFFICIENCY", "INVALID_TARGET_OUTPUT"] as const) {
      assert.ok(hasWarning(m.warnings, code), code);
    }
    assert.equal(m.kpis.ucl, null);
    assert.equal(m.kpis.minimumMP, null);
    assert.equal(m.kpis.plannedOutput, null);
    assert.equal(m.kpis.taktTime, null);
  });
  it("target output null is 'not set' — no warning", () => {
    const layout = baseLayout();
    layout.settings.targetOutputPerHour = null;
    const m = computeLayoutMetrics(layout);
    assert.ok(!hasWarning(m.warnings, "INVALID_TARGET_OUTPUT"));
    assert.equal(m.kpis.taktTime, null);
  });
});

describe("Engine guarantees", () => {
  it("does not mutate its input", () => {
    const layout = baseLayout();
    const before = JSON.stringify(layout);
    computeLayoutMetrics(layout);
    assert.equal(JSON.stringify(layout), before);
  });
  it("is deterministic", () => {
    assert.deepEqual(computeLayoutMetrics(baseLayout()), computeLayoutMetrics(baseLayout()));
  });
  it("Σ A.MAN = layout MP whenever no minutes are idle (base, support, PCS, merged)", () => {
    const pcs = supportLayout({}, ref(5, { supportPcs: 40 }));
    pcs.settings.supportMode = "pcs";
    for (const layout of [baseLayout(), supportLayout({ supMin: 15 }, ref(5)), pcs, mergedLayout()]) {
      const k = computeLayoutMetrics(layout).kpis;
      assertClose(k.totalAMan, k.layoutMP);
    }
  });
  it("workstations are reported in WS-number order regardless of input order", () => {
    const layout = baseLayout();
    layout.workstations.reverse();
    assert.deepEqual(computeLayoutMetrics(layout).workstations.map((w) => w.no), [1, 2, 3, 4, 5]);
  });
});
