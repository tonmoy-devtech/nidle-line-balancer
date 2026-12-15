// Phase 3 — the three objectives on the documented toy examples, plus the
// "never return an infeasible layout" guarantee on impossible inputs.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { optimizeBestSkillFit, optimizeMaxOutput, optimizeMinManpower, generateAlternatives, MIN_MANPOWER_NEEDS_TARGET } from "../../optimizer/objectives.ts";
import { compareAlternatives } from "../../optimizer/layoutComparison.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { constraintContextFor } from "../../optimizer/layoutMaterializer.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import type { LayoutAlternative, OptimizerInput } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { assertClose } from "../lineBalancingFixtures.ts";
import { row, toyInput } from "./phase3Fixtures.ts";

const kpis = (a: LayoutAlternative) => {
  assert.equal(a.status, "ok", a.reason ?? "");
  assert.ok(a.evaluation);
  return a.evaluation.metrics.kpis;
};

describe("Maximum Production Output — toy (docs/phase-3 §4.1)", () => {
  const a = optimizeMaxOutput(toyInput(6));
  // docs/phase-3 §4.1 documented 0.40 / 150 pcs/hr by merging B (WS4) + F (WS7)
  // — three line positions apart, which the provisional proximity rule now
  // forbids. Uneven split (2026-12-15): C (0.50) gets one full operator (WS2)
  // plus 25.7 min of the operator who also runs B on the next station (WS3 + WS4).
  it("6 operators reach a 0.35 bottleneck = 171.43 pcs/hr with an uneven split of C (was 0.40 / 150)", () => {
    const k = kpis(a);
    // The uneven share is the searched cycle ÷ SMV; the binary search stops
    // within ~1e-9 min of 0.35, so these KPIs match to 1e-6, not exactly.
    const SEARCH_TOL = 1e-6;
    assert.equal(k.layoutMP, 6);
    assertClose(k.bottleneckWorkload, 0.35, "bottleneck", SEARCH_TOL);
    assertClose(k.standardPaceOutput, 60 / 0.35, "standard-pace output", SEARCH_TOL);
    assertClose(k.potentialOutput, 200);
    assertClose(k.balanceEfficiencyPct, (100 * 0.35 ** -1) / (200 / 60), "balance efficiency", SEARCH_TOL);
    assert.deepEqual(a.layout?.mergeConfigs?.map((m) => m.wsIds), [[3, 4]], "the merged stations are neighbours");
    const c = a.layout?.workstations.filter((w) => w.assignOps.some((o) => o.seq === 3)).map((w) => w.avMin) ?? [];
    assert.equal(c.length, 2);
    assert.ok(Math.abs((c[0] ?? 0) - (c[1] ?? 0)) > 1, `uneven split of C: ${c.join(" / ")} min`);
  });
  it("does not claim optimality (predicted 171.43 < predicted-output bound 200) and reports the bound", () => {
    assert.equal(a.optimality.provenOptimal, false);
    assertClose(a.optimality.outputUpperBound, 200);
    assert.equal(a.optimality.manpowerLowerBound, null);
  });
  it("is feasible when re-checked independently with evaluateLayout", () => {
    assert.ok(a.layout);
    const input = toyInput(6);
    assert.equal(evaluateLayout(a.layout, constraintContextFor(input, resolveRules(undefined))).feasible, true);
  });
  it("more operators never lower the output (6 → 8)", () => {
    assert.ok((kpis(optimizeMaxOutput(toyInput(8))).predictedOutput ?? 0) >= (kpis(a).predictedOutput ?? 0) - 1e-9);
  });
});

describe("Minimum Manpower — toy, target on PREDICTED output (docs/phase-3 §4.2)", () => {
  // All operators at 100 %, NPT 0: predicted = standard pace. Lower bound = ⌈T × 1.80 ÷ 60⌉.
  // These tests check the SALBP-1 search itself, so the manpower policy is
  // widened (± 50 % around Planned MP 6 → 3–9) to never bind; the policy has its
  // own tests (manpowerPolicy.test.ts).
  // The proximity rule is switched off here for the same reason: these merges
  // (e.g. D + F) are far apart on the line. The proximity test below covers it.
  const withTarget = (t: number) => toyInput(6, { settings: { ...toyInput(6).settings, targetOutputPerHour: t }, rules: { manpowerTolerance: 0.5, mergedWorkstationMaxGap: undefined } });
  it("target 100 → 4 operators, predicted 109.09; lower bound 3 → gap 1, not claimed minimal", () => {
    const a = optimizeMinManpower(withTarget(100));
    const k = kpis(a);
    assert.equal(k.layoutMP, 4);
    assertClose(k.predictedOutput, 60 / 0.55);
    assert.equal(a.optimality.manpowerLowerBound, 3);
    assert.equal(a.optimality.provenOptimal, false);
    assert.match(a.optimality.note, /gap 1/);
  });
  it("target 120 → 4 operators (D + F merged) = lower bound ⌈3.6⌉ = 4 → proven minimum", () => {
    const a = optimizeMinManpower(withTarget(120));
    const k = kpis(a);
    assert.equal(k.layoutMP, 4);
    assertClose(k.predictedOutput, 120);
    assert.equal(a.optimality.manpowerLowerBound, 4);
    assert.equal(a.optimality.provenOptimal, true);
  });
  it("target 150 → 5 operators = lower bound ⌈4.5⌉ = 5 → proven minimum (was 6, gap 1, before uneven splits)", () => {
    const a = optimizeMinManpower(withTarget(150));
    assert.equal(kpis(a).layoutMP, 5);
    assert.ok((kpis(a).predictedOutput ?? 0) >= 150 - 1e-9);
    assert.equal(a.optimality.manpowerLowerBound, 5);
    assert.equal(a.optimality.provenOptimal, true);
  });
  it("the note always states predicted ≥ target and shows F5 only as a reference", () => {
    const a = optimizeMinManpower(withTarget(120));
    assert.match(a.optimality.note, /Predicted output 120\.00 ≥ target 120\.00/);
    assert.match(a.optimality.note, /Minimum MP at 85 % efficiency = 5 \(reference only/, "F5 says 5, yet 4 operators provably suffice");
  });
  it("without a required target output it is not run (no layout, no evaluation work, clear reason)", () => {
    const a = optimizeMinManpower(toyInput(6));
    assert.equal(a.status, "notRun");
    assert.equal(a.layout, null);
    assert.equal(a.evaluation, null);
    assert.equal(a.stats.evaluations, 0);
    assert.equal(a.reason, MIN_MANPOWER_NEEDS_TARGET);
  });
  it("a target of 0 or less is infeasible, not silently replaced", () => {
    const a = optimizeMinManpower(toyInput(6, { settings: { ...toyInput(6).settings, targetOutputPerHour: 0 } }));
    assert.equal(a.status, "infeasible");
  });
});

describe("Best Skill Fit — explicit trade-off (docs/phase-3 §4.3)", () => {
  const input = (loss: number): OptimizerInput => ({
    ...toyInput(2),
    ob: [row(1, "S1op", "Prep", "SNLS", 0.3), row(2, "S2op", "Assembly", "OVL", 0.4)],
    operators: ["P", "Q", "R"].map((id) => ({ id, name: id, present: true, trainedOperations: [] })),
    machineSkills: [
      { operatorId: "P", mcType: "SNLS", performance: 1.1 }, { operatorId: "P", mcType: "OVL", performance: 0.75 },
      { operatorId: "Q", mcType: "OVL", performance: 0.72 }, { operatorId: "R", mcType: "OVL", performance: 0.95 },
    ],
    operationHistory: [{ operatorId: "P", seq: 1, performance: 1.1, sampleCount: 50 }, { operatorId: "Q", seq: 2, performance: 1.2, sampleCount: 40 }],
    machineInventory: { SNLS: 1, OVL: 1 },
    rules: { bestFitAllowedOutputLoss: loss },
  });
  it("Max Output uses Q (fast, margin 0.02): 180 pcs/hr", () => {
    const a = optimizeMaxOutput(input(0.05));
    assertClose(kpis(a).predictedOutput, 180);
    assertClose(a.skillFit?.minSkillMargin, 0.02);
  });
  it("allowed loss 5 %: no safer assignment fits — keeps Q at 180", () => {
    const a = optimizeBestSkillFit(input(0.05), optimizeMaxOutput(input(0.05)));
    assertClose(kpis(a).predictedOutput, 180);
    assertClose(a.skillFit?.minSkillMargin, 0.02);
  });
  it("allowed loss 25 %: switches to R — margin 0.25, output 142.5 (−37.5)", () => {
    const a = optimizeBestSkillFit(input(0.25), optimizeMaxOutput(input(0.25)));
    assertClose(kpis(a).predictedOutput, 142.5);
    assertClose(a.skillFit?.minSkillMargin, 0.25);
    assert.ok((kpis(a).predictedOutput ?? 0) >= 0.75 * 180 - 1e-9);
  });
});

describe("Never returns an infeasible layout", () => {
  it("2 single-skilled operators cannot cover 3 machine types → infeasible, no layout", () => {
    const base = toyInput(2);
    const single = base.operators.map((o, i) => ({ operatorId: o.id, mcType: ["SNLS", "OVL", "FL"][i % 3] as string, performance: 1 }));
    const a = optimizeMaxOutput({ ...base, machineSkills: single });
    assert.equal(a.status, "infeasible");
    assert.equal(a.layout, null);
    assert.ok(a.reason);
  });
  it("…but 2 multi-skilled operators CAN run the line by working several machines (merged WS)", () => {
    const a = optimizeMaxOutput(toyInput(2));
    assert.equal(kpis(a).layoutMP, 2);
    assert.equal(a.evaluation?.feasible, true);
  });
  it("no qualified operator for a machine → infeasible with a reason", () => {
    const base = toyInput(6);
    const a = optimizeMaxOutput({ ...base, machineSkills: base.machineSkills.filter((s) => s.mcType !== "FL") });
    assert.equal(a.status, "infeasible");
    assert.match(a.reason ?? "", /qualified|operators/);
  });
  it("a dependency cycle → infeasible before any search", () => {
    const base = toyInput(6);
    const ob = base.ob.map((o) => (o.seq === 1 ? { ...o, dep: "6" } : o));
    assert.equal(optimizeMaxOutput({ ...base, ob }).status, "infeasible");
  });
  it("an unreachable target (needs more operators than are present) → infeasible", () => {
    const base = toyInput(6);
    const a = optimizeMinManpower({ ...base, operators: base.operators.slice(0, 3), settings: { ...base.settings, targetOutputPerHour: 300 } });
    assert.equal(a.status, "infeasible");
  });
});

describe("Comparison table", () => {
  const input = toyInput(6, { settings: { ...toyInput(6).settings, targetOutputPerHour: 100 } });
  const alts = generateAlternatives(input);
  const table = compareAlternatives(alts);
  it("has the required rows and takes every value from the engine", () => {
    for (const key of ["manpower", "workstations", "bottleneck", "predictedBottleneck", "predictedOutput", "balanceEfficiency", "balanceLoss", "lineEfficiency", "machineUtilization", "warnings", "minSkillMargin"]) {
      assert.ok(table.some((r) => r.key === key), key);
    }
    assert.ok(!table.some((r) => r.key === "styleSmv" || r.key === "targetCycle"), "identical / internal rows are not compared");
    const mp = table.find((r) => r.key === "manpower");
    assert.equal(mp?.values.maxOutput, alts[0]?.evaluation?.metrics.kpis.layoutMP);
    // Manpower policy: Planned MP 6 ± 5 % allows exactly 6, so Minimum Manpower
    // uses 6 (4 would meet the target without the policy — see the toy tests above).
    assert.equal(mp?.values.minManpower, alts[1]?.evaluation?.metrics.kpis.layoutMP);
    assert.equal(mp?.values.minManpower, 6);
  });
  it("marks new Phase 3 KPIs as provisional", () => {
    assert.equal(table.find((r) => r.key === "machineUtilization")?.provisional, true);
    assert.equal(table.find((r) => r.key === "predictedOutput")?.provisional, false);
  });
  it("machine utilisation = Σ machine busy time ÷ (machine stations × bottleneck): Max Output toy = 76.2 %", () => {
    // machine stations: A .30, C (two stations, .50 in all), B .20, D .25, E .35 → 1.60 ÷ (6 × 0.35) (F is a helper)
    const util = table.find((r) => r.key === "machineUtilization")?.values.maxOutput;
    assertClose(util, (1.6 / (6 * 0.35)) * 100, "machine utilisation", 1e-6); // searched cycle, see the toy test
  });
});
