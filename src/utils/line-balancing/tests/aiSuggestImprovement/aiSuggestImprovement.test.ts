// AI Suggest improvement (2026-12-15): workload balancing (uneven splits,
// reclaiming idle operators), PROVISIONAL operator proximity, and support
// workstations. Plan and decisions: docs/ai-suggest-improvement/plan.md.
//
// Every generated layout is still judged by the same evaluateLayout as a
// manual layout; these tests check the new rules and that no hard constraint
// is ever broken to reach a better number.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { computeLayoutMetrics } from "../../layoutMetrics.ts";
import { validateLayoutConstraints } from "../../layoutConstraints.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { evaluationContextFor } from "../../evaluationContext.ts";
import { largestPositionStep, mergedGroupProximityViolations, supportProximityViolations } from "../../workstationProximity.ts";
import { createSession, optimizeMaxOutput, optimizeMinManpower, generateAlternatives, type OptimizerSession } from "../../optimizer/objectives.ts";
import { buildStations, equalizeStandaloneSplits, splitShares } from "../../optimizer/stationBuilder.ts";
import { planRespectsPrecedence, planWithinProximity, relocateAndMerge, supportWithinProximity, unitWithinProximity } from "../../optimizer/stationMerge.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { DEFAULT_PROVISIONAL_RULES } from "../../optimizer/provisionalRules.ts";
import { ref, ws } from "../lineBalancingFixtures.ts";
import { row, toyInput } from "../phase3/phase3Fixtures.ts";
import type { LayoutInput, LayoutSettings, OBOperation } from "../../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutAlternative, OptimizerInput, ProvisionalRules, StationPlan } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

const settings = (plannedMP: number, target: number | null = null): LayoutSettings =>
  ({ plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 0, supportMode: "minutes" });
const styleInput = (styleId: string, lineId: string, mp: number, rules?: Partial<ProvisionalRules>, extra: Partial<OptimizerInput> = {}): OptimizerInput => {
  const style = D.styles.find((s) => s.id === styleId)!;
  const smv = style.ob.reduce((s, o) => s + o.smv, 0);
  return { ...optimizerInputForStyle(D, styleId, lineId, settings(mp, Math.round((mp * 60 * 0.85) / smv)), rules), ...extra };
};
const kpis = (a: LayoutAlternative) => a.evaluation?.metrics.kpis;

/** Every hard rule, re-checked from the layout itself (not from the optimizer's own bookkeeping). */
function assertFactoryValid(a: LayoutAlternative, label: string, maxGap: number | null): void {
  assert.equal(a.status, "ok", `${label}: ${a.reason}`);
  const e = a.evaluation!;
  const layout = a.layout!;
  assert.ok(e.feasible, `${label}: feasible`);
  assert.deepEqual(e.metrics.minuteViolations, [], `${label}: Assigned + Support ≤ Available on every WS`);
  const errors = [...e.metrics.warnings, ...e.constraints.warnings].filter((w) => w.severity === "error");
  assert.deepEqual(errors.map((w) => w.code), [], `${label}: no error`);
  if (maxGap !== null) {
    assert.deepEqual(mergedGroupProximityViolations(layout.mergeConfigs ?? [], layout.workstations.map((w) => w.no), maxGap), [], `${label}: merged WS close`);
    assert.deepEqual(supportProximityViolations(layout.workstations, maxGap), [], `${label}: support WS close`);
  }
  for (const w of layout.workstations) {
    // Support follows the v3 board rules: never the same op assigned AND supported on one WS,
    // same machine type (helper ops excepted), support minutes within the WS's available minutes.
    for (const r of w.supportOps) assert.ok(!w.assignOps.some((x) => x.seq === r.seq), `${label}: WS${w.no} assigns and supports seq ${r.seq}`);
    assert.ok(w.supMin >= 0 && w.supMin < w.avMin, `${label}: WS${w.no} support ${w.supMin} < Av ${w.avMin}`);
  }
}

// ── A. Workload balancing ──────────────────────────────────────────────────

describe("Uneven splits", () => {
  it("fill mode: all shares but the last at the cycle, the remainder last; equal mode unchanged", () => {
    const s = splitShares(0.55, 0.26, 3, "fill");
    assert.equal(s.length, 3);
    assert.ok(Math.abs((s[0] as number) * 0.55 - 0.26) < 1e-12 && Math.abs((s[1] as number) * 0.55 - 0.26) < 1e-12);
    assert.ok(Math.abs((s[2] as number) * 0.55 - 0.03) < 1e-12, "remainder 0.03 min");
    assert.ok(Math.abs(s.reduce((a, b) => a + b, 0) - 1) < 1e-12);
    assert.deepEqual(splitShares(0.55, 0.26, 3, "equal"), [1 / 3, 1 / 3, 1 / 3]);
    // A remainder equal to a full share is just an equal split.
    assert.deepEqual(splitShares(0.6, 0.3, 2, "fill"), [0.5, 0.5]);
  });

  it("a remainder station that found no partner goes back to an equal split; a merged one stays uneven", () => {
    const session = createSession(toyInput(6)) as OptimizerSession;
    const built = buildStations(session.graph, 0.35, session.rules, { SNLS: 5, OVL: 5, FL: 5 }, "fill");
    assert.ok(built.ok);
    const c = built.stations.map((s, i) => (s.split?.seq === 3 ? i : -1)).filter((i) => i >= 0);
    assert.equal(c.length, 2);
    assert.notEqual(built.stations[c[0] as number]?.load, built.stations[c[1] as number]?.load, "uneven before merging");
    const alone = built.stations.map((s) => ({ ...s, tasks: s.tasks.map((t) => ({ ...t })) }));
    equalizeStandaloneSplits(session.graph, alone, alone.map((_, i) => [i]));
    assert.equal(alone[c[0] as number]?.load, alone[c[1] as number]?.load, "standalone → equal");
    const merged = built.stations.map((s) => ({ ...s, tasks: s.tasks.map((t) => ({ ...t })) }));
    const units = merged.map((_, i) => [i]).filter((u) => u[0] !== c[1] && u[0] !== (c[1] as number) + 1);
    units.push([c[1] as number, (c[1] as number) + 1]);
    equalizeStandaloneSplits(session.graph, merged, units);
    assert.notEqual(merged[c[0] as number]?.load, merged[c[1] as number]?.load, "remainder in a merged unit stays uneven");
  });

  it("the toy line reaches 171.43 pcs/hr with 6 operators (equal splits only: 150)", () => {
    const a = optimizeMaxOutput(toyInput(6));
    assertFactoryValid(a, "toy", 1);
    assert.ok((kpis(a)?.predictedOutput ?? 0) > 171.4);
  });
});

describe("Reclaiming idle operators (Polo, Planned MP 25, Line 01)", () => {
  // Before 2026-12-15: 26 people, predicted 230.00, balance 73.1 %, with
  // Collar Topstitch split 0.14 + 0.14 and Shoulder Join 0.15 + 0.15.
  const a = optimizeMaxOutput(styleInput("STY-POLO-01", "L01", 25));
  it("is valid, keeps or beats the former predicted output and balance", () => {
    assertFactoryValid(a, "Polo MP25", 1);
    assert.ok((kpis(a)?.predictedOutput ?? 0) >= 230 - 1e-6, `${kpis(a)?.predictedOutput}`);
    assert.ok((kpis(a)?.balanceEfficiencyPct ?? 0) > 73.1, `${kpis(a)?.balanceEfficiencyPct}`);
  });
  it("stays inside the manpower policy (24–26 people) and labels itself estimated", () => {
    const people = kpis(a)?.layoutPeople ?? 0;
    assert.ok(people >= 24 && people <= 26, `${people}`);
    assert.equal(a.optimality.provenOptimal, false);
  });
});

describe("Operations that cannot legally be merged stay apart", () => {
  it("a unit with no qualified operator, or holding a support station, is never formed", () => {
    // Only P1 runs FL, only P2 runs OVL: an FL + OVL unit has nobody.
    const input = toyInput(6, {
      machineSkills: [
        { operatorId: "P1", mcType: "FL", performance: 1 }, { operatorId: "P2", mcType: "OVL", performance: 1 },
        ...["P3", "P4", "P5", "P6", "P7", "P8"].flatMap((id) => [{ operatorId: id, mcType: "SNLS", performance: 1 }, { operatorId: id, mcType: "OVL", performance: 1 }]),
      ],
    });
    const a = optimizeMaxOutput(input);
    if (a.status === "ok") {
      const layout = a.layout!;
      for (const m of layout.mergeConfigs ?? []) {
        const machines = new Set(m.wsIds.map((no) => layout.workstations.find((w) => w.no === no)?.mcType));
        assert.ok(!(machines.has("FL") && machines.has("OVL")), JSON.stringify(m.wsIds));
        for (const no of m.wsIds) assert.equal(layout.workstations.find((w) => w.no === no)?.supMin, 0, "no support WS in a merged unit");
      }
    }
  });
});

// ── B. Operator proximity (PROVISIONAL flow-order model) ───────────────────

describe("Proximity rule — line positions", () => {
  it("neighbours are fine, a gap is measured in positions (ranks of WS numbers), not WS numbers", () => {
    assert.equal(largestPositionStep([3, 4]), 1);
    assert.equal(largestPositionStep([1, 2, 3]), 1);
    assert.equal(largestPositionStep([1, 14]), 13);
    assert.deepEqual(mergedGroupProximityViolations([{ wsIds: [4, 5] }], [1, 2, 3, 4, 5], 1), []);
    assert.deepEqual(mergedGroupProximityViolations([{ wsIds: [1, 14] }], [1, 2, 13, 14], 1), [{ wsNos: [1, 14], step: 3 }]);
    // WS2 and WS5 are neighbours when WS3 and WS4 do not exist.
    assert.deepEqual(mergedGroupProximityViolations([{ wsIds: [2, 5] }], [1, 2, 5, 6], 1), []);
    assert.equal(unitWithinProximity([0, 2], 1), false);
    assert.equal(unitWithinProximity([0, 2], 2), true);
    assert.equal(unitWithinProximity([0, 9], null), true, "rule off");
  });

  it("support distance: to the NEAREST workstation where the operation is assigned", () => {
    assert.equal(supportWithinProximity([2, 3], 4, 1), true);
    assert.equal(supportWithinProximity([2, 3], 5, 1), false);
    assert.equal(supportWithinProximity([], 5, 1), true, "nothing assigned: not this rule's concern");
  });
});

/**
 * Five independent preparation operations (separate parts, so no flow-order
 * constraint between them): one operator runs WS1 + WS5, and WS4 supports A
 * (assigned on WS1) — both three positions apart.
 */
const OB: OBOperation[] = [
  row(1, "A", "Pocket", "SNLS", 0.4), row(2, "B", "Cuff", "OVL", 0.3), row(3, "C", "Hood", "OVL", 0.3),
  row(4, "D", "Label", "SNLS", 0.2), row(5, "E", "Placket", "SNLS", 0.1),
];
const farLayout = (): LayoutInput => ({
  ob: OB.map((o) => ({ ...o })),
  workstations: [
    ws(1, { assign: [ref(1)], mcType: "SNLS", operator: "X", avMin: 40 }),
    ws(2, { assign: [ref(2)], mcType: "OVL", operator: "Y" }),
    ws(3, { assign: [ref(3)], mcType: "OVL", operator: "Z" }),
    ws(4, { assign: [ref(4)], mcType: "SNLS", operator: "W", supMin: 10, support: [ref(1)] }),
    ws(5, { assign: [ref(5)], mcType: "SNLS", operator: "X", avMin: 20 }),
  ],
  mergeConfigs: [{ id: null, wsIds: [1, 5] }],
  settings: settings(4),
});

describe("Proximity rule — on the board it is a WARNING, never an error", () => {
  it("far merged WS and far support WS are reported; the layout stays feasible", () => {
    const ctx = { mergedWorkstationMaxGap: 1 };
    const report = validateLayoutConstraints(farLayout(), ctx);
    const codes = report.warnings.map((w) => w.code);
    assert.ok(codes.includes("MERGED_WORKSTATIONS_FAR_APART"));
    assert.ok(codes.includes("SUPPORT_WORKSTATION_FAR_APART"));
    assert.ok(report.warnings.filter((w) => w.code.endsWith("_FAR_APART")).every((w) => w.severity === "warning"));
    assert.equal(report.errorCount, 0);
    assert.equal(evaluateLayout(farLayout(), ctx).feasible, true);
  });
  it("not checked when the rule is off, or for a layout stored before the rule", () => {
    assert.ok(!validateLayoutConstraints(farLayout(), {}).warnings.some((w) => w.code.endsWith("_FAR_APART")));
    const { mergedWorkstationMaxGap: _gap, ...oldRules } = DEFAULT_PROVISIONAL_RULES;
    const ctx = evaluationContextFor({ rules: { ...oldRules }, context: { machineInventory: null, helperMachineTypes: [], operators: [] }, layout: { performance: undefined } });
    assert.equal(ctx.mergedWorkstationMaxGap, null);
  });
  it("is the default rule: direct neighbours (1)", () => {
    assert.equal(DEFAULT_PROVISIONAL_RULES.mergedWorkstationMaxGap, 1);
  });
});

describe("Proximity rule — AI Suggest never proposes a violation", () => {
  for (const gap of [1, 2]) {
    it(`gap ${gap}: every style, Planned MP 12–30, Line 01 — no far merged WS and no far support WS`, () => {
      for (const style of D.styles) {
        for (const mp of [12, 16, 20, 25, 30]) {
          const a = optimizeMaxOutput(styleInput(style.id, "L01", mp, { mergedWorkstationMaxGap: gap }));
          if (a.status !== "ok") continue; // reported, never padded (checked below)
          assertFactoryValid(a, `${style.item} MP${mp} gap ${gap}`, gap);
        }
      }
    });
  }

  it("a light station is moved next to its partner only when the flow order allows it", () => {
    const input = styleInput("STY-HOOD-03", "L01", 16);
    const session = createSession(input) as OptimizerSession;
    let checked = 0;
    for (const cycle of [0.45, 0.55, 0.65, 0.8]) {
      const built = buildStations(session.graph, cycle, session.rules, input.machineInventory);
      if (!built.ok) continue; // too few machines for this cycle
      checked += 1;
      const plan: StationPlan = { cycle, stations: built.stations, units: built.stations.map((_, i) => [i]) };
      const r = relocateAndMerge(session.ctx, session.graph, plan, cycle, null, 1);
      assert.ok(planRespectsPrecedence(session.graph, r.plan), `cycle ${cycle}`);
      assert.ok(planWithinProximity(r.plan, 1), `cycle ${cycle}`);
      assert.equal(r.plan.stations.length, plan.stations.length, "stations are moved, never added or removed");
    }
    assert.ok(checked >= 2, "at least two cycles were buildable");
  });

  it("proximity has a price, stated openly: toy target 120 needs 5 operators instead of 4 (D + F are far apart)", () => {
    const withTarget = (gap: number | undefined) =>
      toyInput(6, { settings: { ...toyInput(6).settings, targetOutputPerHour: 120 }, rules: { manpowerTolerance: 0.5, mergedWorkstationMaxGap: gap } });
    const far = optimizeMinManpower(withTarget(undefined));
    const near = optimizeMinManpower(withTarget(1));
    assert.equal(kpis(far)?.layoutMP, 4);
    assert.equal(kpis(near)?.layoutMP, 5);
    assertFactoryValid(near, "toy target 120 gap 1", 1);
  });

  it("when proximity makes a layout impossible, it is reported (Polo, 18 operations, 5 operators)", () => {
    const a = optimizeMaxOutput(optimizerInputForStyle(D, "STY-POLO-01", "L01", settings(5, 50)));
    assert.equal(a.status, "infeasible");
    assert.equal(a.layout, null);
    assert.ok((a.reason ?? "").length > 0);
    // Without the rule the same input has a layout (operators then walk along the line).
    const off = optimizeMaxOutput(optimizerInputForStyle(D, "STY-POLO-01", "L01", settings(5, 50), { mergedWorkstationMaxGap: undefined }));
    assert.equal(off.status, "ok");
  });
});

// ── C. Support workstations ────────────────────────────────────────────────

describe("Support WS — engine arithmetic matches the v3 board (nidleweb-react)", () => {
  // v3: assigned capacity = Av − supMin; support minutes go to the supported
  // op; op workload = SMV × 60 ÷ (assigned + support minutes), counted once.
  const layout: LayoutInput = {
    ob: [row(1, "A", "Assembly", "SNLS", 0.5), row(2, "B", "Assembly", "SNLS", 0.2)],
    workstations: [
      ws(1, { assign: [ref(1)], mcType: "SNLS", operator: "P" }),
      ws(2, { assign: [ref(2)], mcType: "SNLS", operator: "Q", supMin: 20, support: [ref(1)] }),
    ],
    mergeConfigs: [],
    settings: settings(2),
  };
  const m = computeLayoutMetrics(layout);
  const opA = m.operations.find((o) => o.seq === 1)!;
  const opB = m.operations.find((o) => o.seq === 2)!;
  it("assigned and support minutes are kept apart and add up per operation", () => {
    assert.equal(opA.assignedMinutes, 60);
    assert.equal(opA.supportMinutes, 20);
    assert.equal(opA.allocatedMinutes, 80);
    assert.equal(opB.assignedMinutes, 40, "WS2 keeps Av − support for its own op");
    assert.equal(opB.supportMinutes, 0);
  });
  it("workloads: A = 0.5 × 60 ÷ 80, B = 0.2 × 60 ÷ 40; no minute counted twice", () => {
    assert.ok(Math.abs((opA.workload ?? 0) - (0.5 * 60) / 80) < 1e-12);
    assert.ok(Math.abs((opB.workload ?? 0) - (0.2 * 60) / 40) < 1e-12);
    const total = m.workstations.reduce((s, w) => s + w.assignedMinutes + w.supportBudget, 0);
    assert.equal(total, 120, "two operators = 120 minutes, no more");
    assert.equal(m.kpis.layoutPeople, 2, "a support WS adds no person");
  });
});

describe("Support WS — AI Suggest, same input with support disabled and enabled", () => {
  // Trouser, Planned MP 20, Line 05: support replaces a parallel station.
  const base = styleInput("STY-TRS-04", "L05", 20);
  const on = optimizeMaxOutput(base);
  const off = optimizeMaxOutput({ ...base, useSupport: false });
  const supportWs = (a: LayoutAlternative) => (a.layout?.workstations ?? []).filter((w) => w.supMin > 0);

  it("disabled: no support WS anywhere", () => {
    assertFactoryValid(off, "support off", 1);
    assert.equal(supportWs(off).length, 0);
  });
  it("enabled: support is used, every hard rule holds, predicted output is not lower", () => {
    assertFactoryValid(on, "support on", 1);
    assert.ok(supportWs(on).length > 0);
    assert.ok((kpis(on)?.predictedOutput ?? 0) >= (kpis(off)?.predictedOutput ?? 0) - 1e-9);
  });
  it("support is never given by a merged (shared-operator) workstation, and its minutes come out of its own hour", () => {
    const layout = on.layout!;
    const merged = new Set((layout.mergeConfigs ?? []).flatMap((m) => m.wsIds));
    const metrics = on.evaluation!.metrics;
    for (const w of supportWs(on)) {
      assert.ok(!merged.has(w.no), `WS${w.no}`);
      const wm = metrics.workstations.find((x) => x.no === w.no)!;
      assert.ok(Math.abs(wm.assignedMinutes + wm.supportBudget - w.avMin) < 1e-9, `WS${w.no}: assigned + support = Av`);
      for (const r of w.supportOps) {
        const opMc = layout.ob.find((o) => o.seq === r.seq)?.mcType;
        assert.equal(opMc, w.mcType, `WS${w.no} supports seq ${r.seq} on the same machine`);
      }
    }
  });
  it("the three objectives still run and Best Skill Fit keeps Maximum Output's plan", () => {
    const [max, , best] = generateAlternatives(base);
    assert.equal(max?.status, "ok");
    if (best?.status === "ok") assert.deepEqual(best.plan?.stations, max?.plan?.stations);
  });
});

// ── D. Determinism ─────────────────────────────────────────────────────────

describe("Determinism", () => {
  it("identical input → identical layout (new constructions and moves included)", () => {
    const input = styleInput("STY-TEE-02", "L01", 12);
    assert.equal(JSON.stringify(optimizeMaxOutput(input).layout), JSON.stringify(optimizeMaxOutput(input).layout));
  });
  it("never mutates the input", () => {
    const input = styleInput("STY-JKT-05", "L01", 20);
    const snap = JSON.stringify(input);
    optimizeMaxOutput(input);
    assert.equal(JSON.stringify(input), snap);
  });
});
