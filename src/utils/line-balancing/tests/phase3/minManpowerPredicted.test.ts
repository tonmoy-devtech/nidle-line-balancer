// Regression — approved decision (2026-11-28): Minimum Manpower meets its
// target only when PREDICTED output ≥ target. Planned output alone never counts.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import {
  createSession,
  meetsTargetOutput,
  optimizeMinManpower,
  predictedManpowerLowerBound,
  realize,
} from "../../optimizer/objectives.ts";
import { buildStations } from "../../optimizer/stationBuilder.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import type { LayoutSettings } from "../../../../types/pre-production/lineBalancing.types.ts";
import { assertClose } from "../lineBalancingFixtures.ts";
import { toyInput } from "./phase3Fixtures.ts";

const settings = (target: number): LayoutSettings =>
  ({ plannedMP: 20, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 5, supportMode: "minutes" });
const trouser = (target: number) => optimizerInputForStyle(D, "STY-TRS-04", "L01", settings(target));

describe("Trouser regression — planned 102, predicted 87.9, target 100", () => {
  // The layout the previous (planned-output) rule accepted: built at C = 60 × 0.85 ÷ 100.
  // Rebuilt explicitly (same stations, same two merged units) because the
  // optimizer now merges differently: split stations may join merged units and
  // far-apart merges are not proposed (2026-12-15). The check below is about
  // the rule, not about how this layout is found.
  const session = createSession({ ...trouser(100), rules: { mergedWorkstationMaxGap: undefined } });
  assert.ok(!("reason" in session));
  const cycle = (60 * 0.85) / 100;
  const built = buildStations(session.graph, cycle, session.rules, session.input.machineInventory);
  assert.ok(built.ok);
  const mergedUnits = [[5, 16], [7, 19]];
  const inMerged = new Set(mergedUnits.flat());
  const units = [...built.stations.map((_, i) => i).filter((i) => !inMerged.has(i)).map((i) => [i]), ...mergedUnits].sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  const candidate = realize(session, { cycle, stations: built.stations, units });
  assert.ok(candidate);
  const old = { candidate };
  const k = old.candidate.evaluation.metrics.kpis;

  it("the old layout really has planned 102.00 and predicted 87.89 pcs/hr with 19 operators", () => {
    assertClose(k.plannedOutput, 102, "planned", 1e-9);
    assertClose(k.predictedOutput, 87.89, "predicted", 0.005);
    assert.equal(k.layoutMP, 19);
    assert.equal(old.candidate.evaluation.feasible, true);
  });
  it("is NOT reported as meeting the target (predicted 87.89 < 100)", () => {
    assert.equal(meetsTargetOutput(old.candidate.evaluation, 100), false);
  });
  it("Minimum Manpower returns a layout whose PREDICTED output meets the target", () => {
    const a = optimizeMinManpower(trouser(100));
    assert.equal(a.status, "ok", a.reason ?? "");
    const kk = a.evaluation?.metrics.kpis;
    assert.ok((kk?.predictedOutput ?? 0) >= 100, `predicted ${kk?.predictedOutput}`);
    assert.equal(a.evaluation && meetsTargetOutput(a.evaluation, 100), true);
    assert.ok((kk?.layoutMP ?? 0) >= (a.optimality.manpowerLowerBound ?? Infinity));
  });
  it("never claims a proven minimum above the fewest operators allowed (lower bound, but not below the policy minimum)", () => {
    const a = optimizeMinManpower(trouser(100));
    const used = a.evaluation?.metrics.kpis.layoutMP ?? 0;
    // Manpower policy (Planned MP 20 ± 5 % → 19–21): the fewest allowed is max(lower bound, 19).
    assert.equal(a.optimality.provenOptimal, used === Math.max(a.optimality.manpowerLowerBound ?? 0, 19));
    if (!a.optimality.provenOptimal) assert.match(a.optimality.note, /\(gap \d+\)\. Not proven minimal/);
  });
});

describe("Target not achievable", () => {
  it("Trouser at 200 pcs/hr: above what the line can produce (not the policy), no layout, with the reason and fix", () => {
    const a = optimizeMinManpower(trouser(200));
    assert.equal(a.status, "infeasible");
    assert.equal(a.layout, null);
    assert.equal(a.optimality.provenOptimal, false);
    // Even unlimited operators cannot reach 200: the DNLS machines are all in use at the bottleneck.
    assert.match(a.reason ?? "", /^Target 200\.00 pcs\/hr is above what this line can produce: the best layout reaches \d+\.\d{2} pcs\/hr with \d+ people/);
    assert.match(a.reason ?? "", /all 3 DNLS machines are in use at the bottleneck/);
    assert.match(a.reason ?? "", /To fix it: lower the target to \d+\.\d{2} pcs\/hr or less, or add DNLS machines\./);
    assert.match(a.reason ?? "", /This is not caused by the manpower policy \(allowed 19–21 people \(Planned MP 20 ± 5 %\)\)\./);
  });
  it("an operation with no qualified present operator makes any target unachievable", () => {
    const base = toyInput(6, { settings: { ...toyInput(6).settings, targetOutputPerHour: 50 } });
    const a = optimizeMinManpower({ ...base, machineSkills: base.machineSkills.filter((s) => s.mcType !== "FL") });
    assert.equal(a.status, "infeasible");
    assert.match(a.reason ?? "", /no qualified, present operator/);
  });
});

describe("Predicted-output lower bound", () => {
  it("toy at standard pace: ⌈T × 1.80 ÷ 60⌉ (100 → 3, 120 → 4, 150 → 5)", () => {
    for (const [t, lb] of [[100, 3], [120, 4], [150, 5]] as const) {
      const s = createSession(toyInput(6));
      assert.ok(!("reason" in s));
      assert.equal(predictedManpowerLowerBound(s, t), lb);
    }
  });
  it("faster operators lower it; NPT raises it", () => {
    const fast = toyInput(6);
    const sFast = createSession({ ...fast, machineSkills: fast.machineSkills.map((m) => ({ ...m, performance: 1.2 })) });
    const sNpt = createSession({ ...fast, settings: { ...fast.settings, expectedNptPct: 10 } });
    assert.ok(!("reason" in sFast) && !("reason" in sNpt));
    // helper op F stays at 1.0 (no machine skill): work = 1.60 ÷ 1.2 + 0.20 = 1.5333
    assert.equal(predictedManpowerLowerBound(sFast, 150), Math.ceil((150 * (1.6 / 1.2 + 0.2)) / 60));
    assert.equal(predictedManpowerLowerBound(sNpt, 150), Math.ceil((150 * 1.8) / (60 * 0.9)));
  });
  it("is a true lower bound: no style's result uses fewer operators", () => {
    for (const style of D.styles) {
      const input = optimizerInputForStyle(D, style.id, "L01", { ...settings(100), plannedMP: style.ob.length });
      const a = optimizeMinManpower(input);
      if (a.status !== "ok") continue;
      assert.ok((a.evaluation?.metrics.kpis.layoutMP ?? 0) >= (a.optimality.manpowerLowerBound ?? Infinity), style.item);
      assert.ok((a.evaluation?.metrics.kpis.predictedOutput ?? 0) >= 100 - 1e-9, style.item);
    }
  });
});
