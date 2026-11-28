// Audit §5 — three complete scenarios: every engine field is compared with the
// independent exact oracle, then cross-formula consistency is checked.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeLayoutMetrics } from "../../layoutMetrics.ts";
import { AUDIT_SCENARIOS, toLayoutInput } from "./auditScenarios.ts";
import { Fraction, runOracle } from "./exactOracle.ts";

const REL_TOL = 1e-12;
const close = (actual: number | null | undefined, expected: Fraction, label: string): void => {
  assert.ok(actual !== null && actual !== undefined, `${label}: engine returned ${String(actual)}`);
  const e = expected.toNumber();
  const err = Math.abs(actual - e) / Math.max(1, Math.abs(e));
  assert.ok(err <= REL_TOL, `${label}: engine ${actual} vs exact ${e} (${expected.toString()}), rel err ${err}`);
};
const near = (a: number | null, b: number | null, label: string, tol = 1e-9): void => {
  assert.ok(a !== null && b !== null, `${label}: null`);
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${label}: ${a} vs ${b}`);
};

for (const scenario of AUDIT_SCENARIOS) {
  describe(`Audit scenario ${scenario.name}`, () => {
    const m = computeLayoutMetrics(toLayoutInput(scenario));
    const o = runOracle(scenario);
    const k = m.kpis;

    it("has no error-severity warnings (valid layout)", () => {
      assert.deepEqual(m.warnings.filter((w) => w.severity === "error"), []);
    });

    it("every KPI matches the exact oracle", () => {
      close(k.styleSmv, o.styleSmv, "styleSmv");
      close(k.effectiveStyleSmv, o.effectiveStyleSmv, "effectiveStyleSmv");
      close(k.pitchTime, o.pitch, "pitchTime");
      close(k.ucl, o.ucl, "ucl");
      close(k.lcl, o.lcl, "lcl");
      if (o.takt) close(k.taktTime, o.takt, "taktTime");
      if (o.minMP !== null) assert.equal(k.minimumMP, Number(o.minMP));
      close(k.layoutMP, o.layoutMP, "layoutMP");
      assert.equal(k.distinctOperators, o.distinctOperators);
      close(k.bottleneckWorkload, o.bottleneck, "bottleneck");
      close(k.potentialOutput, o.potential, "potential");
      close(k.standardPaceOutput, o.actual, "actual");
      close(k.balancingLoss, o.loss, "loss");
      close(k.balancingLossPct, o.lossPct, "lossPct");
      close(k.balanceEfficiencyPct, o.balanceEff, "balanceEff");
      close(k.plannedOutput, o.planned, "planned");
      close(k.plannedLineEfficiencyPct, o.plannedLineEff, "plannedLineEff");
      close(k.predictedBottleneckWorkload, o.predictedBottleneck, "predictedBottleneck");
      close(k.predictedOutput, o.predicted, "predicted");
      close(k.predictedLineEfficiencyPct, o.predictedLineEff, "predictedLineEff");
      close(k.totalAMan, o.totalAMan, "totalAMan");
      close(k.totalRMan, o.totalRMan, "totalRMan");
    });

    it("every operation matches the exact oracle", () => {
      for (const op of m.operations) {
        const x = o.ops.get(op.seq);
        assert.ok(x, `oracle op ${op.seq}`);
        const tag = `op${op.seq}`;
        close(op.rate, x.rate, `${tag} rate`);
        close(op.workload, x.workload, `${tag} workload`);
        close(op.allocatedMinutes, x.allocated, `${tag} allocated`);
        close(op.effectiveWorkContent, x.effectiveContent, `${tag} effectiveContent`);
        close(op.aMan, x.aMan, `${tag} aMan`);
        close(op.rMan, x.rMan, `${tag} rMan`);
        close(op.manpowerGap, x.gap, `${tag} gap`);
        close(op.predictedRate, x.predictedRate, `${tag} predictedRate`);
        close(op.predictedWorkload, x.predictedWorkload, `${tag} predictedWorkload`);
      }
    });

    it("every workstation and merged unit matches the exact oracle", () => {
      for (const w of m.workstations) {
        const x = o.stations.get(w.no);
        assert.ok(x, `oracle WS${w.no}`);
        close(w.supportBudget, x.budget, `WS${w.no} budget`);
        close(w.assignCapacity, x.capacity, `WS${w.no} capacity`);
        close(w.load, x.load, `WS${w.no} load`);
        close(w.predictedLoad, x.predictedLoad, `WS${w.no} predictedLoad`);
        for (const e of w.entries) {
          const eff = x.effSmv.get(`${e.role}:${e.seq}`);
          const perf = x.perf.get(`${e.role}:${e.seq}`);
          assert.ok(eff && perf, `oracle entry WS${w.no} ${e.role}:${e.seq}`);
          close(e.effectiveSmv, eff, `WS${w.no} ${e.role}:${e.seq} effSmv`);
          close(e.performance.performance, perf.perf, `WS${w.no} ${e.role}:${e.seq} perf`);
          assert.equal(e.performance.source, perf.source, `WS${w.no} ${e.role}:${e.seq} perf source`);
        }
      }
      for (const u of m.units.filter((x) => x.kind === "merged")) {
        const x = o.mergedLoads.get(u.wsNos.join(","));
        assert.ok(x, `oracle merged ${u.id}`);
        close(u.load, x, `${u.id} load`);
      }
    });

    // ── Cross-formula consistency ───────────────────────────────────────────
    it("Style SMV reconciles with the operation SMVs", () => {
      near(k.styleSmv, m.operations.reduce((s, op) => s + (op.smv ?? 0), 0), "Σ op SMV");
    });

    it("available and support minutes reconcile on every workstation", () => {
      for (const w of m.workstations) {
        const assigned = w.entries.filter((e) => e.role === "assign").reduce((s, e) => s + e.allocatedMinutes, 0);
        const support = w.entries.filter((e) => e.role === "support").reduce((s, e) => s + e.allocatedMinutes, 0);
        near(support, w.supportBudget, `WS${w.no} Σ support = budget`);
        near(assigned + w.supportBudget, w.avMin, `WS${w.no} assigned + support = Av`);
        near(w.assignCapacity, w.avMin - w.supportBudget, `WS${w.no} capacity = Av − budget`);
      }
    });

    it("A.MAN and R.MAN reconcile with manpower (same minutes/60 basis)", () => {
      near(k.totalAMan, k.layoutMP, "Σ A.MAN = Layout MP");
      near(k.totalRMan, k.plannedMP, "Σ R.MAN = Planned MP");
      for (const op of m.operations) near(op.aMan, op.allocatedMinutes / 60, `op${op.seq} A.MAN = minutes/60`);
    });

    it("workload × rate = 60 for every op; parallel stations pool rates (no double count)", () => {
      for (const op of m.operations) {
        near((op.workload ?? 0) * (op.rate ?? 0), 60, `op${op.seq}`);
        const sum = m.workstations.flatMap((w) => w.entries).filter((e) => e.seq === op.seq).reduce((s, e) => s + e.rate, 0);
        near(op.rate, sum, `op${op.seq} rate = Σ station rates`);
      }
    });

    it("bottleneck = slowest operation; no workstation or unit load exceeds it", () => {
      const slowest = Math.max(...m.operations.map((op) => op.workload ?? 0));
      near(k.bottleneckWorkload, slowest, "bottleneck");
      for (const w of m.workstations) assert.ok((w.load ?? 0) <= (k.bottleneckWorkload ?? 0) + 1e-12, `WS${w.no}`);
      for (const u of m.units) assert.ok((u.load ?? 0) <= (k.bottleneckWorkload ?? 0) + 1e-12, u.id);
    });

    it("Actual = 60/bottleneck ≤ Potential; loss % + balance efficiency = 100", () => {
      near(k.standardPaceOutput, 60 / (k.bottleneckWorkload ?? Number.NaN), "actual");
      assert.ok((k.standardPaceOutput ?? 0) <= (k.potentialOutput ?? 0) + 1e-9);
      near((k.balancingLossPct ?? 0) + (k.balanceEfficiencyPct ?? 0), 100, "sum to 100");
    });

    it("Balance efficiency and Line efficiency stay separate: line eff = balance eff × Eff% at plan", () => {
      const eff = toLayoutInput(scenario).settings.targetEfficiencyPct / 100;
      near(k.plannedLineEfficiencyPct, (k.balanceEfficiencyPct ?? 0) * eff, "line = balance × Eff");
      assert.ok((k.plannedLineEfficiencyPct ?? 0) < (k.balanceEfficiencyPct ?? 0), "not the same number");
    });

    it("predicted output = 60 / predicted bottleneck × (1 − NPT) and uses Layout MP in line efficiency", () => {
      const npt = toLayoutInput(scenario).settings.expectedNptPct / 100;
      near(k.predictedOutput, (60 / (k.predictedBottleneckWorkload ?? Number.NaN)) * (1 - npt), "predicted");
      near(k.predictedLineEfficiencyPct, ((k.predictedOutput ?? 0) * k.styleSmv / (k.layoutMP * 60)) * 100, "predicted line eff");
    });

    it("merged groups count one position and one operator", () => {
      for (const u of m.units.filter((x) => x.kind === "merged")) {
        near(u.positions, 1, `${u.id} positions`);
        const ops = new Set(u.wsNos.map((no) => m.workstations.find((w) => w.no === no)?.operator));
        assert.equal(ops.size, 1, `${u.id} single operator`);
      }
      assert.equal(k.distinctOperators + k.unstaffedPositions, m.units.filter((u) => u.active).length);
    });
  });
}
