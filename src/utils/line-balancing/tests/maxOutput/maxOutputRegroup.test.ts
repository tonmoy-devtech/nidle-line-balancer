// Maximum Production Output — bottleneck-aware regrouping (Polo Shirt case).
//
// Root cause (reproduced): greedy merging pairs stations by STANDARD load only.
// On the Polo Shirt (18 ops, Planned MP 5/6) it merged an OVL station with a
// BTN station into one unit that only one slow operator is qualified for, so
// that unit capped predicted output at 29.96 pcs/hr with 5 AND 6 operators.
// The local search could not undo it: its only N-preserving re-merge tried a
// single pair and only pairs within the standard construction cycle — all of
// which had no qualified operator.
// Fix: re-merge tries the lightest STAFFABLE pairs (no standard-cycle cap) and,
// when no local move helps, stations are regrouped among the same operators by
// a hill-climb on the exact bottleneck assignment's predicted cycle. Every
// candidate is still materialised and judged by the engine (feasible only).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { buildPrecedenceGraph } from "../../precedence.ts";
import { WarningCollector } from "../../lineBalancingValidation.ts";
import { createSession, generateAlternatives, optimizeMaxOutput, optimizeMinManpower, realize, regroupUnits, type OptimizerSession } from "../../optimizer/objectives.ts";
import { bottleneckAssignment } from "../../optimizer/operatorAssignment.ts";
import { constraintContextFor } from "../../optimizer/layoutMaterializer.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import { MIN_PERFORMANCE_SAMPLES } from "../../lineBalancingConstants.ts";
import { row, toyInput } from "../phase3/phase3Fixtures.ts";
import type { LayoutInput, LayoutSettings } from "../../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutAlternative, OptimizerInput, OptimizerOperator, PlanStation, StationPlan } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

// ── Helpers ────────────────────────────────────────────────────────────────

const kpis = (a: LayoutAlternative) => a.evaluation?.metrics.kpis;
const predicted = (a: LayoutAlternative) => kpis(a)?.predictedOutput ?? 0;

/** Independent precedence oracle: every WS of a predecessor ≤ the first WS of the op. */
function backwardFlows(layout: LayoutInput): string[] {
  const g = buildPrecedenceGraph(layout.ob, new WarningCollector());
  const where = new Map<number, number[]>();
  for (const w of layout.workstations) for (const r of [...w.assignOps, ...w.supportOps]) where.set(r.seq, [...(where.get(r.seq) ?? []), w.no]);
  const out: string[] = [];
  for (const [seq, preds] of g.predecessors) for (const p of preds) {
    const a = where.get(seq) ?? [];
    const b = where.get(p) ?? [];
    if (a.length > 0 && b.length > 0 && Math.min(...a) < Math.max(...b)) out.push(`${seq}←${p}`);
  }
  return out;
}

/** Hard business rules every generated layout must satisfy, checked explicitly. */
function assertValidLayout(alt: LayoutAlternative, input: OptimizerInput, label: string): void {
  assert.equal(alt.status, "ok", label);
  const layout = alt.layout as LayoutInput;
  const e = alt.evaluation;
  assert.ok(e?.feasible, `${label}: feasible`);
  assert.deepEqual(e?.metrics.minuteViolations, [], `${label}: assigned + support ≤ available minutes`);
  const codes = new Set(e?.constraints.warnings.filter((w) => w.severity === "error").map((w) => w.code));
  for (const c of ["PRECEDENCE_VIOLATION", "MACHINE_TYPE_MISMATCH", "MACHINE_INVENTORY_EXCEEDED", "SKILL_BELOW_THRESHOLD", "TRAINING_REQUIRED_UNQUALIFIED"]) {
    assert.ok(!codes.has(c as never), `${label}: no ${c}`);
  }
  assert.deepEqual(backwardFlows(layout), [], `${label}: no backward flow`);
  // One operator per unit, never shared between units, never absent.
  const merged = new Map<number, number>();
  (layout.mergeConfigs ?? []).forEach((m, k) => m.wsIds.forEach((no) => merged.set(no, k)));
  const unitOperator = new Map<string, string>();
  for (const w of layout.workstations) {
    assert.ok(w.operator.trim() !== "", `${label}: WS${w.no} has an operator`);
    const unit = merged.has(w.no) ? `m${merged.get(w.no)}` : `w${w.no}`;
    const prev = unitOperator.get(unit);
    assert.ok(prev === undefined || prev === w.operator, `${label}: one operator per merged unit`);
    unitOperator.set(unit, w.operator);
  }
  const ops = [...unitOperator.values()];
  assert.equal(new Set(ops).size, ops.length, `${label}: no operator on two units`);
  const present = new Set(input.operators.filter((o) => o.present).map((o) => o.id));
  assert.ok(ops.every((o) => present.has(o)), `${label}: only present operators`);
}

// ── The exact reported scenario ────────────────────────────────────────────

const POLO = D.styles.find((s) => s.item === "Polo Shirt");
const poloSettings = (plannedMP: number, expectedNptPct = 0): LayoutSettings =>
  ({ plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: 50, expectedNptPct, supportMode: "minutes" });
// The reported scenario predates the provisional proximity rule: with 18
// operations on 5–6 operators, each operator must run stations spread along
// the line, so these regrouping tests switch the rule off. Under the rule
// (direct neighbours only) the same input is reported infeasible —
// see tests/proximity/proximity.test.ts.
const NO_PROXIMITY = { mergedWorkstationMaxGap: undefined };
const poloInput = (plannedMP: number, npt = 0) => optimizerInputForStyle(D, (POLO as { id: string }).id, "L01", poloSettings(plannedMP, npt), NO_PROXIMITY);

/** Values AI Suggest produced BEFORE this fix (same data), for "never worse" checks. */
const BEFORE = { n5: 29.96, n6: 29.96, minManpowerMP: 7 };

describe("Polo Shirt, 18 operations, MP 5, target 50, NPT 0 (reported scenario)", () => {
  const input5 = poloInput(5);
  const snapshot = JSON.stringify(input5);
  const [maxOutput, minManpower, bestFit] = generateAlternatives(input5) as [LayoutAlternative, LayoutAlternative, LayoutAlternative];
  const smv = input5.ob.reduce((s, o) => s + o.smv, 0);
  const potential = (n: number) => (n * 60) / smv;

  it("the data matches the report: 18 operations, 51 present operators", () => {
    assert.equal(input5.ob.length, 18);
    assert.equal(input5.operators.filter((o) => o.present).length, 51);
  });

  it("Maximum Output with 5 operators: valid layout, better than before, within the potential-output bound", () => {
    assertValidLayout(maxOutput, input5, "maxOutput N=5");
    assert.ok((kpis(maxOutput)?.layoutMP ?? 99) <= 5);
    assert.ok(predicted(maxOutput) > BEFORE.n5 * 1.1, `predicted ${predicted(maxOutput)} should clearly beat ${BEFORE.n5}`);
    assert.ok((kpis(maxOutput)?.standardPaceOutput ?? Infinity) <= potential(5) + 1e-9);
    assert.equal(maxOutput.optimality.provenOptimal, false, "still labelled estimated");
    const upper = maxOutput.optimality.outputUpperBound;
    assert.ok(upper !== null && predicted(maxOutput) <= upper + 1e-9, "predicted output stays within the predicted-output bound");
    assert.equal(maxOutput.optimality.manpowerLowerBound, null);
  });

  it("Maximum Output with 6 operators beats 5 and at least matches the hand-built 6-operator layout (≥ 34.88)", () => {
    const input6 = poloInput(6);
    const six = optimizeMaxOutput(input6);
    assertValidLayout(six, input6, "maxOutput N=6");
    assert.ok((kpis(six)?.layoutMP ?? 99) <= 6);
    assert.ok(predicted(six) > predicted(maxOutput) + 1e-6, "the 6th operator now improves output");
    assert.ok(predicted(six) >= 34.88 - 1e-6, `predicted ${predicted(six)}`);
  });

  it("the old bottleneck (an OVL + BTN unit only one slow operator could run) is relieved", () => {
    // Predicted bottleneck workload was 2.0025 min/pc (seq 14) before the fix.
    assert.ok((kpis(maxOutput)?.predictedBottleneckWorkload ?? Infinity) < 2.0025 - 1e-6);
  });

  it("Minimum Manpower stays within the manpower policy: Planned MP 5 ± 5 % allows exactly 5, so 50 pcs/hr is reported infeasible", () => {
    assert.equal(minManpower.status, "infeasible");
    assert.equal(minManpower.layout, null);
    assert.match(minManpower.reason ?? "", /infeasible under the current manpower policy \(allowed 5 people \(Planned MP 5 ± 5 %\)\)/);
  });

  it("with a policy wide enough (± 50 % → 3–7) Minimum Manpower meets 50 pcs/hr with fewer operators than before", () => {
    const wide = { ...input5, rules: { ...NO_PROXIMITY, manpowerTolerance: 0.5 } };
    const minManpower = optimizeMinManpower(wide);
    assertValidLayout(minManpower, wide, "minManpower");
    assert.ok(predicted(minManpower) >= 50 - 1e-9);
    const mp = kpis(minManpower)?.layoutMP ?? 99;
    assert.ok(mp > 5, "may exceed Planned MP 5 (5 operators cannot reach 50)");
    assert.ok(mp < BEFORE.minManpowerMP, `uses ${mp} operators (was ${BEFORE.minManpowerMP})`);
    assert.ok((minManpower.optimality.manpowerLowerBound ?? 0) <= mp);
  });

  it("Best Skill Fit keeps its purpose: Max Output's station plan, safest assignment within 95 % of its output", () => {
    assertValidLayout(bestFit, input5, "bestSkillFit");
    assert.deepEqual(bestFit.plan?.stations, maxOutput.plan?.stations);
    assert.deepEqual(bestFit.plan?.units, maxOutput.plan?.units);
    assert.ok(predicted(bestFit) >= 0.95 * predicted(maxOutput) - 1e-9);
    assert.ok((bestFit.skillFit?.minSkillMargin ?? -Infinity) >= (maxOutput.skillFit?.minSkillMargin ?? Infinity) - 1e-9);
  });

  it("is deterministic and never mutates the input (SMV, operations, operators)", () => {
    assert.equal(JSON.stringify(input5), snapshot);
    const again = generateAlternatives(poloInput(5));
    assert.deepEqual(again.map((a) => a.layout), [maxOutput, minManpower, bestFit].map((a) => a.layout));
  });

  it("NPT is deducted in predicted output only: same layout, standard-pace unchanged, predicted × (1 − NPT)", () => {
    const layout = maxOutput.layout as LayoutInput;
    const ctx = constraintContextFor(input5, resolveRules(input5.rules));
    const at0 = evaluateLayout(layout, ctx).metrics.kpis;
    const at10 = evaluateLayout({ ...layout, settings: { ...layout.settings, expectedNptPct: 10 } }, ctx).metrics.kpis;
    assert.equal(at10.standardPaceOutput, at0.standardPaceOutput);
    assert.equal(at10.bottleneckWorkload, at0.bottleneckWorkload);
    assert.ok(Math.abs((at10.predictedOutput ?? 0) - 0.9 * (at0.predictedOutput ?? 0)) < 1e-9);
  });
});

// ── regroupUnits on a small, exact case ────────────────────────────────────

/**
 * Assembly chain 1 SNLS → 2 OVL → 3 SNLS → 4 OVL (0.5 min each). X and Y run
 * both machines but OVL at 0.75; Z is SNLS-only (1.0), W is OVL-only (1.0).
 * Greedy merging pairs neighbours: (1 + 2), (3 + 4) — mixed units only X / Y
 * can run, bottleneck 1.0 ÷ 0.75 = 1.333. Same-machine pairs (1 + 3), (2 + 4)
 * go to Z and W: bottleneck 1.0.
 */
const MIXED_OB = [row(1, "A", "Assembly", "SNLS", 0.5), row(2, "B", "Assembly", "OVL", 0.5), row(3, "C", "Assembly", "SNLS", 0.5), row(4, "D", "Assembly", "OVL", 0.5)];
const op = (id: string): OptimizerOperator => ({ id, name: id, present: true, trainedOperations: [] });
function mixedInput(plannedMP: number, overrides: Partial<OptimizerInput> = {}): OptimizerInput {
  return toyInput(plannedMP, {
    ob: MIXED_OB.map((o) => ({ ...o })),
    operators: [op("X"), op("Y"), op("Z"), op("W")],
    machineSkills: [
      { operatorId: "X", mcType: "SNLS", performance: 1 }, { operatorId: "X", mcType: "OVL", performance: 0.75 },
      { operatorId: "Y", mcType: "SNLS", performance: 1 }, { operatorId: "Y", mcType: "OVL", performance: 0.75 },
      { operatorId: "Z", mcType: "SNLS", performance: 1 }, { operatorId: "W", mcType: "OVL", performance: 1 },
    ],
    machineInventory: { SNLS: 2, OVL: 2 },
    // The better grouping pairs stations 1 + 3 and 2 + 4 (two positions apart):
    // a regrouping test, so the provisional proximity rule is off here.
    rules: { mergedWorkstationMaxGap: undefined },
    ...overrides,
  });
}
const station = (seq: number, machine: string, extra: Partial<PlanStation> = {}): PlanStation =>
  ({ machine, tasks: [{ seq, share: 1 }], load: 0.5, split: null, support: null, ...extra });
const mixedPlan = (): StationPlan => ({
  cycle: 1, stations: [station(1, "SNLS"), station(2, "OVL"), station(3, "SNLS"), station(4, "OVL")], units: [[0, 1], [2, 3]],
});
const sessionOf = (input: OptimizerInput) => createSession(input) as OptimizerSession;

describe("regroupUnits — who works which stations", () => {
  it("swaps stations so same-machine units go to the fast specialists (bottleneck 1.333 → 1.0)", () => {
    const s = sessionOf(mixedInput(2));
    const plan = mixedPlan();
    assert.ok(Math.abs((bottleneckAssignment(s.ctx, plan)?.maxCycle ?? 0) - 1 / 0.75) < 1e-9);
    const next = regroupUnits(s, plan);
    assert.ok(next);
    assert.deepEqual(next.units, [[0, 2], [1, 3]]);
    assert.equal(next.units.length, plan.units.length, "operator count unchanged");
    assert.deepEqual(next.stations, plan.stations, "stations (machines, tasks, order) unchanged");
    assert.ok(Math.abs((bottleneckAssignment(s.ctx, next)?.maxCycle ?? 0) - 1) < 1e-9);
    assert.deepEqual(plan.units, [[0, 1], [2, 3]], "input plan not mutated");
    // The engine agrees: 45 → 60 pcs/hr predicted, and the regrouped layout is feasible.
    const before = realize(s, plan);
    const after = realize(s, next);
    assert.ok(before?.evaluation.feasible && after?.evaluation.feasible);
    assert.ok(Math.abs((before?.evaluation.metrics.kpis.predictedOutput ?? 0) - 45) < 1e-6);
    assert.ok(Math.abs((after?.evaluation.metrics.kpis.predictedOutput ?? 0) - 60) < 1e-6);
  });

  it("returns null when no grouping is better (all operators equal)", () => {
    const s = sessionOf(mixedInput(2, {
      machineSkills: ["X", "Y", "Z", "W"].flatMap((id) => [{ operatorId: id, mcType: "SNLS", performance: 1 }, { operatorId: id, mcType: "OVL", performance: 1 }]),
    }));
    assert.equal(regroupUnits(s, mixedPlan()), null);
  });

  it("never moves a support station into a merged unit (a split station may join one since 2026-12-15)", () => {
    const s = sessionOf(mixedInput(3));
    const plan: StationPlan = {
      cycle: 1,
      stations: [station(1, "SNLS"), station(2, "OVL", { split: { seq: 2, index: 1, count: 1 } }), station(3, "SNLS"), station(4, "OVL", { support: { seq: 3, minutes: 5 } })],
      units: [[0, 2], [1], [3]],
    };
    const next = regroupUnits(s, plan);
    for (const u of (next ?? plan).units) if (u.length > 1) assert.ok(!u.includes(3), JSON.stringify(u));
  });

  it("never invents a staffing: an unstaffable grouping gives null, a returned grouping is always staffable", () => {
    // Only X runs OVL, so two mixed SNLS + OVL units cannot both be staffed.
    const s = sessionOf(mixedInput(2, {
      operators: [op("X"), op("Z")],
      machineSkills: [{ operatorId: "X", mcType: "OVL", performance: 1 }, { operatorId: "X", mcType: "SNLS", performance: 1 }, { operatorId: "Z", mcType: "SNLS", performance: 1 }],
    }));
    assert.equal(bottleneckAssignment(s.ctx, mixedPlan()), null);
    assert.equal(regroupUnits(s, mixedPlan()), null);
    const ok = regroupUnits(sessionOf(mixedInput(2)), mixedPlan());
    assert.ok(ok && bottleneckAssignment(sessionOf(mixedInput(2)).ctx, ok) !== null);
  });

  it("respects the minimum skill: an operator below it is never used", () => {
    // X / Y OVL 0.65 < 0.70 minimum → only W may run OVL; Z / X / Y SNLS.
    const s = sessionOf(mixedInput(2, {
      machineSkills: [
        { operatorId: "X", mcType: "SNLS", performance: 1 }, { operatorId: "X", mcType: "OVL", performance: 0.65 },
        { operatorId: "Y", mcType: "SNLS", performance: 1 }, { operatorId: "Y", mcType: "OVL", performance: 0.65 },
        { operatorId: "Z", mcType: "SNLS", performance: 1 }, { operatorId: "W", mcType: "OVL", performance: 1 },
      ],
    }));
    assert.equal(bottleneckAssignment(s.ctx, mixedPlan()), null, "mixed units cannot be staffed at all");
    const alt = optimizeMaxOutput(mixedInput(2, { machineSkills: s.input.machineSkills }));
    assertValidLayout(alt, s.input, "skill threshold");
    for (const w of alt.layout?.workstations ?? []) if (w.mcType === "OVL") assert.equal(w.operator, "W");
  });
});

// ── End-to-end on small cases ──────────────────────────────────────────────

describe("Maximum Output — bottleneck-aware decisions end to end", () => {
  it("2 operators on the mixed case: the optimizer itself finds the 60 pcs/hr grouping (greedy merge gives 45)", () => {
    const input = mixedInput(2);
    const alt = optimizeMaxOutput(input);
    assertValidLayout(alt, input, "mixed N=2");
    assert.ok(Math.abs(predicted(alt) - 60) < 1e-6, `predicted ${predicted(alt)}`);
    // Each operator now runs one machine type only (X and Z are equally fast on SNLS: either is right).
    const machinesOf = new Map<string, Set<string>>();
    for (const w of alt.layout?.workstations ?? []) machinesOf.set(w.operator, new Set([...(machinesOf.get(w.operator) ?? []), w.mcType]));
    assert.ok([...machinesOf.values()].every((m) => m.size === 1), JSON.stringify([...machinesOf].map(([k, v]) => [k, [...v]])));
    assert.ok(alt.layout?.workstations.some((w) => w.mcType === "OVL" && w.operator === "W"), "the OVL specialist runs OVL");
  });

  it("an extra operator that cannot help (one machine, one operation) legitimately gives no improvement", () => {
    // Planned MP 2 ± 50 % → 1–3 people: the policy allows leaving the spare operator unused.
    const one = (n: number) => toyInput(n, { ob: [row(1, "Only", "Assembly", "SNLS", 1)], machineInventory: { SNLS: 1 }, rules: { manpowerTolerance: 0.5 } });
    const a1 = optimizeMaxOutput(one(1));
    const a2 = optimizeMaxOutput(one(2));
    assertValidLayout(a1, one(1), "N=1");
    assertValidLayout(a2, one(2), "N=2");
    assert.ok(Math.abs(predicted(a2) - predicted(a1)) < 1e-9);
    assert.equal(kpis(a2)?.layoutMP, 1, "the spare operator is not used");
  });

  it("…but under the default policy (Planned MP 2 ± 5 % → exactly 2) the 1-person layout is reported, not padded", () => {
    const a2 = optimizeMaxOutput(toyInput(2, { ob: [row(1, "Only", "Assembly", "SNLS", 1)], machineInventory: { SNLS: 1 } }));
    assert.equal(a2.status, "infeasible");
    assert.equal(a2.layout, null);
    assert.equal(a2.reason, "Planned MP 2 ± 5 % needs at least 2 people, but this line can use only 1: more operators add no output " +
      "(the only SNLS machine is in use at the bottleneck \"Only\"). To fix it: lower Planned MP to 1 (allowed 1), " +
      "raise the Manpower allowance to 50 % or add SNLS machines. No operator was added to make it fit.");
  });

  it("bottleneck splitting: with a second machine the extra operator splits the operation (60 → 120)", () => {
    const one = (n: number) => toyInput(n, { ob: [row(1, "Only", "Assembly", "SNLS", 1)], machineInventory: { SNLS: 2 } });
    const a2 = optimizeMaxOutput(one(2));
    assertValidLayout(a2, one(2), "split");
    assert.equal(a2.layout?.workstations.length, 2);
    assert.ok(Math.abs(predicted(a2) - 120) < 1e-6);
  });

  it("IoT history is used only with ≥ MIN_PERFORMANCE_SAMPLES samples; otherwise the machine-skill fallback", () => {
    const history = (samples: number) => mixedInput(2, { operationHistory: [{ operatorId: "Z", seq: 1, performance: 1.25, sampleCount: samples }] });
    const below = sessionOf(history(MIN_PERFORMANCE_SAMPLES - 1)).ctx.performance("Z", 1);
    const at = sessionOf(history(MIN_PERFORMANCE_SAMPLES)).ctx.performance("Z", 1);
    assert.deepEqual([below.source, below.performance], ["machineSkill", 1]);
    assert.deepEqual([at.source, at.performance], ["history", 1.25]);
    // The optimizer still produces a valid layout with the history in play.
    assertValidLayout(optimizeMaxOutput(history(MIN_PERFORMANCE_SAMPLES)), history(MIN_PERFORMANCE_SAMPLES), "with history");
  });
});

describe("Sample styles — every alternative stays valid", () => {
  it("5 styles × 2 settings: all three alternatives are valid layouts", () => {
    for (const s of D.styles) {
      for (const [mp, target] of [[s.ob.length, 100], [Math.ceil(s.ob.length * 0.7), null]] as const) {
        const input = optimizerInputForStyle(D, s.id, "L01", { plannedMP: mp, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 5, supportMode: "minutes" });
        for (const alt of generateAlternatives(input)) if (alt.status === "ok") assertValidLayout(alt, input, `${s.item} MP${mp} ${alt.objective}`);
      }
    }
  });
});
