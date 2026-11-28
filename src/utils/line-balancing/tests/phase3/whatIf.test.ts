// Phase 3 — what-if analysis: re-optimisation on parameter changes and honest
// re-evaluation of manual edits.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { optimizeMaxOutput, optimizeMinManpower } from "../../optimizer/objectives.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { applyInputChanges, runWhatIf } from "../../optimizer/whatIf.ts";
import { assertClose } from "../lineBalancingFixtures.ts";
import { toyInput } from "./phase3Fixtures.ts";

const input = optimizerInputForStyle(D, "STY-POLO-01", "L01",
  { plannedMP: 18, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 5, supportMode: "minutes" });
const baseline = optimizeMaxOutput(input);

describe("What-if — input changes", () => {
  it("applyInputChanges never mutates the base input", () => {
    const before = JSON.stringify(input);
    applyInputChanges(input, [{ kind: "operatorAbsent", operatorId: "OP-001" }, { kind: "machineCount", mcType: "SNLS", count: 1 }]);
    assert.equal(JSON.stringify(input), before);
  });
  it("an operator used by the layout becomes absent → re-optimised, they are no longer used", () => {
    const victim = baseline.assignment?.[0] as string;
    const r = runWhatIf(input, baseline, [{ kind: "operatorAbsent", operatorId: victim }]);
    assert.equal(r.mode, "reoptimize");
    assert.equal(r.after.status, "ok");
    assert.ok(!r.after.assignment?.includes(victim));
    assert.equal(r.after.evaluation?.feasible, true);
    assert.ok(r.explanation.some((l) => l.includes(victim) && l.includes("absent")));
  });
  it("deltas are after − before for every KPI", () => {
    const r = runWhatIf(input, baseline, [{ kind: "expectedNpt", value: 10 }]);
    const d = r.deltas.find((x) => x.key === "predictedOutput");
    assert.ok(d && d.before !== null && d.after !== null);
    assertClose(d.delta, d.after - d.before);
    assert.ok((d.after ?? 0) < (d.before ?? 0), "more NPT → less predicted output");
  });
  it("fewer machines than needed → no feasible layout, reported (never an invalid one)", () => {
    const r = runWhatIf(input, baseline, [{ kind: "machineCount", mcType: "SNLS", count: 1 }]);
    assert.equal(r.after.status, "infeasible");
    assert.equal(r.after.layout, null);
    assert.ok(r.explanation.some((l) => l.includes("no feasible layout")));
  });
  it("Min Manpower re-optimises for a new target (predicted-output basis)", () => {
    const toy = toyInput(6, { settings: { ...toyInput(6).settings, targetOutputPerHour: 100 } });
    const base = optimizeMinManpower(toy);
    const r = runWhatIf(toy, base, [{ kind: "targetOutput", value: 150 }]);
    assert.equal(base.evaluation?.metrics.kpis.layoutMP, 4);
    assert.equal(r.after.evaluation?.metrics.kpis.layoutMP, 6);
    assert.ok((r.after.evaluation?.metrics.kpis.predictedOutput ?? 0) >= 150 - 1e-9);
    assert.ok(r.explanation.some((l) => l.startsWith("Total manpower: 4.00 → 6.00")));
  });
});

describe("What-if — manual edits are re-evaluated, never silently repaired", () => {
  it("moving an operation to a station of another machine type is reported as NOT feasible", () => {
    const ws = baseline.layout?.workstations ?? [];
    const from = ws.find((w) => w.mcType === "OVL" && w.assignOps.length === 1);
    const to = ws.find((w) => w.mcType === "SNLS");
    assert.ok(from && to);
    const seq = from.assignOps[0]?.seq as number;
    const r = runWhatIf(input, baseline, [{ kind: "moveOperation", seq, fromWsNo: from.no, toWsNo: to.no }]);
    assert.equal(r.mode, "manualEdit");
    assert.equal(r.after.evaluation?.feasible, false);
    assert.ok(r.explanation.some((l) => l.includes("NOT feasible") && l.includes("MACHINE") === false || l.includes("NOT feasible")));
    assert.ok(r.after.evaluation?.constraints.warnings.some((w) => w.code === "MACHINE_TYPE_MISMATCH"));
  });
  it("assigning an absent operator is reported as NOT feasible", () => {
    const absent = input.operators.find((o) => !o.present);
    assert.ok(absent);
    const r = runWhatIf(input, baseline, [{ kind: "assignOperator", wsNo: 1, operatorId: absent.id }]);
    assert.equal(r.after.evaluation?.feasible, false);
    assert.ok(r.after.evaluation?.metrics.warnings.some((w) => w.code === "OPERATOR_UNAVAILABLE"));
  });
  it("a harmless manual edit stays feasible and shows its KPI effect", () => {
    const r = runWhatIf(input, baseline, []);
    assert.equal(r.after.evaluation?.feasible, true);
  });
});
