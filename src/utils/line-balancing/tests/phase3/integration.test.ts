// Phase 3 integration — all five simulated styles × three objectives, plus
// determinism, independent feasibility re-checks, bounds and explanations.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { createSession, generateAlternatives, optimizeMaxOutput, predictedManpowerLowerBound } from "../../optimizer/objectives.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { constraintContextFor } from "../../optimizer/layoutMaterializer.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { minimumManpower } from "../../lineBalancingCalculations.ts";
import { buildPrecedenceGraph } from "../../precedence.ts";
import { WarningCollector } from "../../lineBalancingValidation.ts";
import { DEFAULT_CONSTRAINT_LIMITS, FREE_TYPES } from "../../lineBalancingConstants.ts";
import type { LayoutSettings } from "../../../../types/pre-production/lineBalancing.types.ts";
import { manpowerRange } from "../../manpowerPolicy.ts";
import type { OptimizerInput } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

const settingsFor = (mp: number, target: number | null = null): LayoutSettings =>
  ({ plannedMP: mp, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 5, supportMode: "minutes" });

/** Phase 2 baseline: one op per WS in flow order with greedy qualified operators. */
function baselinePredicted(input: OptimizerInput): number | null {
  const order = buildPrecedenceGraph(input.ob, new WarningCollector()).topologicalOrder ?? [];
  const helpers = new Set([...FREE_TYPES, ...input.helperMachineTypes]);
  const used = new Set<string>();
  const byPriority = [...input.ob].sort((a, b) => Number(b.isTrainingRequired ?? false) - Number(a.isTrainingRequired ?? false) || Number(helpers.has(a.mcType)) - Number(helpers.has(b.mcType)));
  const who = new Map<number, string>();
  for (const op of byPriority) {
    const o = input.operators.find((x) => x.present && !used.has(x.id) &&
      (helpers.has(op.mcType) || (input.machineSkills.find((s) => s.operatorId === x.id && s.mcType === op.mcType)?.performance ?? 0) >= DEFAULT_CONSTRAINT_LIMITS.minSkillPerformance) &&
      (!op.isTrainingRequired || x.trainedOperations.includes(op.operation)));
    if (!o) return null;
    used.add(o.id);
    who.set(op.seq, o.id);
  }
  const layout = {
    ob: input.ob, mergeConfigs: [], settings: input.settings,
    performance: { operationHistory: input.operationHistory, machineSkills: input.machineSkills },
    workstations: order.map((seq, i) => ({ id: `ws-${i + 1}`, no: i + 1, mcType: input.ob.find((o) => o.seq === seq)?.mcType ?? "", operator: who.get(seq) ?? "", deviceId: "", avMin: 60, supMin: 0,
      assignOps: [{ seq, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }], supportOps: [], groups: { assign: [], support: [] } })),
  };
  return evaluateLayout(layout).metrics.kpis.predictedOutput;
}

for (const style of D.styles) {
  describe(`Phase 3 integration — ${style.item}`, () => {
    const mp = style.ob.length;
    const input = optimizerInputForStyle(D, style.id, "L01", settingsFor(mp, 100));
    const rules = resolveRules(undefined);
    const alts = generateAlternatives(input);

    it("all three objectives return a layout", () => {
      for (const a of alts) assert.equal(a.status, "ok", `${a.objective}: ${a.reason}`);
    });
    it("every returned layout is feasible when re-checked independently", () => {
      for (const a of alts) {
        assert.ok(a.layout);
        const recheck = evaluateLayout(a.layout, constraintContextFor(input, rules));
        assert.equal(recheck.feasible, true, a.objective);
        assert.deepEqual(recheck.metrics.kpis, a.evaluation?.metrics.kpis, "stored KPIs equal a fresh engine run");
      }
    });
    it("Max Output beats or equals the Phase 2 one-op-per-WS baseline with the same manpower", () => {
      const base = baselinePredicted(input);
      assert.ok(base !== null);
      assert.ok((alts[0]?.evaluation?.metrics.kpis.predictedOutput ?? 0) >= base - 1e-9,
        `optimizer ${alts[0]?.evaluation?.metrics.kpis.predictedOutput} vs baseline ${base}`);
    });
    it("Min Manpower meets the target on PREDICTED output and never goes below its lower bound", () => {
      const k = alts[1]?.evaluation?.metrics.kpis;
      assert.ok((k?.predictedOutput ?? 0) >= 100 - 1e-9, `predicted ${k?.predictedOutput}`);
      const session = createSession(input);
      assert.ok(!("reason" in session));
      const lb = predictedManpowerLowerBound(session, 100) ?? Infinity;
      assert.equal(alts[1]?.optimality.manpowerLowerBound, lb);
      assert.ok((k?.layoutMP ?? 0) >= lb);
      // Manpower policy: never below ⌈Planned MP × 0.95⌉ nor above ⌊Planned MP × 1.05⌋;
      // "proven minimal" now means the fewest the policy allows (max of bound and minimum).
      const range = manpowerRange(input.settings.plannedMP, rules.manpowerTolerance)!;
      assert.ok((k?.layoutPeople ?? 0) >= range.min && (k?.layoutPeople ?? 0) <= range.max, `${k?.layoutPeople} people, allowed ${range.min}–${range.max}`);
      assert.equal(alts[1]?.optimality.provenOptimal, Math.abs((k?.layoutMP ?? 0) - Math.max(lb, range.min)) < 1e-9);
      assert.match(alts[1]?.optimality.note ?? "", new RegExp(`Minimum MP at 85 % efficiency = ${minimumManpower(k?.styleSmv ?? 0, 100, 85)}`));
    });
    it("Best Skill Fit keeps ≥ 95 % of Max Output and never lowers the smallest skill margin", () => {
      const max = alts[0]?.evaluation?.metrics.kpis.predictedOutput ?? 0;
      assert.ok((alts[2]?.evaluation?.metrics.kpis.predictedOutput ?? 0) >= 0.95 * max - 1e-9);
      assert.ok((alts[2]?.skillFit?.minSkillMargin ?? -1) >= (alts[0]?.skillFit?.minSkillMargin ?? 0) - 1e-9);
    });
    it("uses only present operators, each once (merged units share one)", () => {
      for (const a of alts) {
        const present = new Set(input.operators.filter((o) => o.present).map((o) => o.id));
        assert.ok(a.assignment?.every((id) => present.has(id)));
        assert.equal(new Set(a.assignment).size, a.assignment?.length);
      }
    });
    it("explanations cover every workstation and quote engine numbers", () => {
      const a = alts[0];
      assert.ok(a?.layout && a.evaluation);
      for (const ws of a.layout.workstations) assert.ok(a.explanations.some((e) => e.wsNo === ws.no), `WS${ws.no}`);
      const summary = a.explanations[0]?.text ?? "";
      assert.ok(summary.includes((a.evaluation.metrics.kpis.predictedOutput ?? 0).toFixed(2)), "summary shows the engine's predicted output");
      assert.ok(a.explanations.some((e) => e.scope === "diagnosis" && e.text.startsWith("Predicted bottleneck")));
    });
  });
}

describe("Phase 3 integration — determinism and runtime", () => {
  it("identical input gives an identical result", () => {
    const input = optimizerInputForStyle(D, "STY-JKT-05", "L01", settingsFor(22));
    assert.equal(JSON.stringify(optimizeMaxOutput(input).layout), JSON.stringify(optimizeMaxOutput(input).layout));
  });
  it("respects the evaluation budget", () => {
    const input = { ...optimizerInputForStyle(D, "STY-HOOD-03", "L01", settingsFor(20)), maxEvaluations: 60 };
    const a = optimizeMaxOutput(input);
    assert.ok(a.stats.evaluations <= 60 + 1, `${a.stats.evaluations}`);
    assert.equal(a.status, "ok");
  });
});
