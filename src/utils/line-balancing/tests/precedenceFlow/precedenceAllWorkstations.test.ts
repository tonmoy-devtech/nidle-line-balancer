// Precedence across EVERY workstation of an operation (ENGINE_VERSION 1.0.1).
// Rule: an op may start only at or after the LAST WS where each predecessor is
// done — assigned, each split share and each support WS all count, because they
// all produce pieces of that op in parallel and the line flows WS1 → WSn.
// Before the fix only the FIRST WS of the predecessor was compared, so support
// or split work placed after a dependent op was reported as feasible.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { validateLayoutConstraints } from "../../layoutConstraints.ts";
import { evaluateLayout, type LayoutEvaluation } from "../../layoutEvaluation.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { approvalBlockers } from "../../layoutReadiness.ts";
import { applyEdit } from "../../layoutEdits.ts";
import { applyPlacementRules } from "../../board/placementRules.ts";
import { savedSuggestBlockers } from "../../board/savedSuggest.ts";
import { buildPrecedenceGraph } from "../../precedence.ts";
import { WarningCollector } from "../../lineBalancingValidation.ts";
import { contextFor, documentFromAlternative } from "../../layoutDocumentFactory.ts";
import { createSession, generateAlternatives, optimizeMaxOutput, supportWindow } from "../../optimizer/objectives.ts";
import { buildTaskGraph } from "../../optimizer/taskGraph.ts";
import { constraintContextFor } from "../../optimizer/layoutMaterializer.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import { ref, ws } from "../lineBalancingFixtures.ts";
import { REPRODUCED_INVALID_LAYOUTS, type ReproducedLayout } from "./reproducedLayouts.ts";
import type { EngineWarning, LayoutInput, LayoutSettings, OBOperation } from "../../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutAlternative, OptimizerInput, StationPlan } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

const row = (seq: number, operation: string, part: string, mcType: string, smv: number, dep: string | null = null): OBOperation =>
  ({ seq, operation, mcType, smv, dep, isTrainingRequired: false, part: { id: null, partName: part } });

const SETTINGS: LayoutSettings = { plannedMP: 4, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 0, supportMode: "minutes" };

const layoutOf = (ob: OBOperation[], workstations: LayoutInput["workstations"]): LayoutInput =>
  ({ ob, workstations, mergeConfigs: [], settings: { ...SETTINGS, plannedMP: workstations.length } });

const violations = (layout: LayoutInput): EngineWarning[] =>
  validateLayoutConstraints(layout).warnings.filter((w) => w.code === "PRECEDENCE_VIOLATION");
/** "dependent seq ← predecessor seq" pairs, read from the messages. */
const pairs = (layout: LayoutInput): string[] =>
  violations(layout).map((w) => `${w.seq}←${/predecessor seq (\d+)/.exec(w.message)?.[1]}`).sort();

/** Independent oracle: every WS of every predecessor ≤ the first WS of the op. */
function backwardFlows(layout: LayoutInput, assemblyPartNames?: readonly string[]): string[] {
  const g = buildPrecedenceGraph(layout.ob, new WarningCollector(), assemblyPartNames ? { assemblyPartNames: new Set(assemblyPartNames) } : {});
  const where = new Map<number, number[]>();
  for (const w of layout.workstations) for (const r of [...w.assignOps, ...w.supportOps]) where.set(r.seq, [...(where.get(r.seq) ?? []), w.no]);
  const out: string[] = [];
  for (const [seq, preds] of g.predecessors) {
    for (const p of preds) {
      const a = where.get(seq) ?? [];
      const b = where.get(p) ?? [];
      if (a.length > 0 && b.length > 0 && Math.min(...a) < Math.max(...b)) out.push(`${seq}←${p}`);
    }
  }
  return out.sort();
}

const notFeasible = (e: LayoutEvaluation) => approvalBlockers({ manualSmvReviews: [], layout: {} as LayoutInput, status: "draft" }, e).some((b) => b.code === "NOT_FEASIBLE");

// ── A / B — support work of a predecessor ──────────────────────────────────

/** Kangaroo Pocket Attach (6) → Shoulder Join (9, dep "6"), as in the Hoodie case. */
const OB_69: OBOperation[] = [
  row(6, "Kangaroo Pocket Attach", "Front", "SNLS", 0.55),
  row(9, "Shoulder Join", "Assembly", "OVL", 0.3, "6"),
];
const supportCase = (supportWs: number): LayoutInput => layoutOf(OB_69.map((o) => ({ ...o })), [
  ws(3, { assign: [ref(6)], mcType: "SNLS", operator: "A" }),
  ws(supportWs, { support: [ref(6)], supMin: 20, mcType: "SNLS", operator: "B" }),
  ws(6, { assign: [ref(9)], mcType: "OVL", operator: "C" }),
].sort((a, b) => a.no - b.no));

describe("A — support of a predecessor AFTER the dependent op is a violation", () => {
  const layout = supportCase(18);
  it("seq 9 on WS6 while seq 6 is also done on WS18 → PRECEDENCE_VIOLATION", () => {
    const v = violations(layout);
    assert.equal(v.length, 1);
    assert.equal(v[0]?.seq, 9);
    assert.equal(v[0]?.wsNo, 6);
    assert.match(v[0]?.message ?? "", /predecessor seq 6 is also done on WS18/);
  });
  it("the layout is not feasible and approval is blocked", () => {
    const e = evaluateLayout({ ...layout, availableOperatorIds: ["A", "B", "C"] });
    assert.equal(e.feasible, false);
    assert.ok(notFeasible(e));
  });
});

describe("B — support of a predecessor BEFORE the dependent op is valid", () => {
  it("seq 6 on WS3 + support WS5, seq 9 on WS6 → no precedence error", () => {
    const layout = supportCase(5);
    assert.deepEqual(violations(layout), []);
    assert.equal(validateLayoutConstraints(layout).errorCount, 0);
  });
  it("support on the dependent op's own WS is allowed (same WS)", () => {
    assert.deepEqual(violations(supportCase(6)), []);
  });
  it("support of the dependent op BEFORE its predecessor's last WS is still a violation", () => {
    const layout = layoutOf(OB_69.map((o) => ({ ...o })), [
      ws(2, { support: [ref(9)], supMin: 10, mcType: "OVL" }),
      ws(3, { assign: [ref(6)], mcType: "SNLS" }),
      ws(6, { assign: [ref(9)], mcType: "OVL" }),
    ]);
    assert.deepEqual(pairs(layout), ["9←6"]);
  });
});

// ── C / D — split operations ───────────────────────────────────────────────

const OB_AB: OBOperation[] = [row(1, "A", "Assembly", "SNLS", 0.6), row(2, "B", "Assembly", "SNLS", 0.3)]; // 2 inferred after 1
const splitCase = (dependentWs: number): LayoutInput => layoutOf(OB_AB.map((o) => ({ ...o })), [
  ws(1, { assign: [ref(1)], mcType: "SNLS" }),
  ws(3, { assign: [ref(1)], mcType: "SNLS" }),
  ws(dependentWs, { assign: [ref(2)], mcType: "SNLS" }),
].sort((a, b) => a.no - b.no));

describe("C / D — split operations", () => {
  it("C: op split on WS1 + WS3, dependent op on WS2 → violation", () => {
    assert.deepEqual(pairs(splitCase(2)), ["2←1"]);
  });
  it("D: op split on WS1 + WS3, dependent op on WS4 → valid", () => {
    assert.deepEqual(violations(splitCase(4)), []);
  });
  it("D': dependent op on the last split WS itself (WS3) → valid", () => {
    const layout = layoutOf(OB_AB.map((o) => ({ ...o })), [
      ws(1, { assign: [ref(1)], mcType: "SNLS" }),
      ws(3, { assign: [ref(1), ref(2)], mcType: "SNLS" }),
    ]);
    assert.deepEqual(violations(layout), []);
  });
});

// ── E / F / G — dependency sources ─────────────────────────────────────────

describe("E — explicit dep \"3,5\" with several WS per predecessor", () => {
  const ob = [row(3, "Three", "Assembly", "SNLS", 0.3), row(5, "Five", "Front", "SNLS", 0.3), row(6, "Six", "Assembly", "SNLS", 0.3, "3,5")];
  it("seq 6 before the last WS of seq 5 (split WS2 + WS4) → violation against 5 only", () => {
    const layout = layoutOf(ob, [
      ws(1, { assign: [ref(3)] }), ws(2, { assign: [ref(5)] }), ws(3, { assign: [ref(6)] }), ws(4, { assign: [ref(5)] }),
    ]);
    assert.deepEqual(pairs(layout), ["6←5"]);
  });
  it("seq 6 after every WS of both predecessors → valid", () => {
    const layout = layoutOf(ob, [
      ws(1, { assign: [ref(3)] }), ws(2, { assign: [ref(5)] }), ws(3, { support: [ref(3)], supMin: 10 }), ws(4, { assign: [ref(5), ref(6)] }),
    ]);
    assert.deepEqual(violations(layout), []);
  });
});

describe("F — blank dep keeps the automatic part / sequence rules", () => {
  // Collar 1 → Collar 2 (feeder chain); Assembly 3 joins after the latest feeder op 2; Assembly 4 after 3.
  const ob = [row(1, "Collar Make", "Collar", "SNLS", 0.3), row(2, "Collar Top", "Collar", "SNLS", 0.3),
    row(3, "Body Join", "Assembly", "SNLS", 0.3), row(4, "Collar Attach", "Assembly", "SNLS", 0.3)];
  const graph = buildPrecedenceGraph(ob, new WarningCollector());
  it("the inferred predecessors are unchanged", () => {
    assert.deepEqual([...graph.predecessors.entries()], [[1, []], [2, [1]], [3, [2]], [4, [3]]]);
    assert.ok([...graph.source.values()].every((s) => s === "inferred"));
  });
  it("support of a feeder op after the next op of the same part → violation", () => {
    const layout = layoutOf(ob, [ws(1, { assign: [ref(1)] }), ws(2, { assign: [ref(2)] }), ws(3, { assign: [ref(3)], support: [ref(1)], supMin: 10 }), ws(4, { assign: [ref(4)] })]);
    assert.deepEqual(pairs(layout), ["2←1"]);
  });
  it("support of the joining feeder op after the assembly op → violation", () => {
    const layout = layoutOf(ob, [ws(1, { assign: [ref(1)] }), ws(2, { assign: [ref(2)] }), ws(3, { assign: [ref(3)] }), ws(4, { assign: [ref(4)], support: [ref(2)], supMin: 10 })]);
    assert.deepEqual(pairs(layout), ["3←2"]);
  });
});

describe("G — several predecessors: the dependent op waits for the last WS of each", () => {
  const ob = [row(2, "Two", "Back", "SNLS", 0.3), row(3, "Three", "Front", "SNLS", 0.3), row(4, "Four", "Assembly", "SNLS", 0.3, "2,3")];
  it("seq 3 also supported on WS5 → seq 4 on WS3 violates only against seq 3", () => {
    const layout = layoutOf(ob, [ws(1, { assign: [ref(2)] }), ws(2, { assign: [ref(3)] }), ws(3, { assign: [ref(4)] }), ws(5, { support: [ref(3)], supMin: 10 })]);
    assert.deepEqual(pairs(layout), ["4←3"]);
  });
  it("both predecessors late → one violation per predecessor", () => {
    const layout = layoutOf(ob, [ws(1, { assign: [ref(4)] }), ws(2, { assign: [ref(2)] }), ws(3, { assign: [ref(3)] })]);
    assert.deepEqual(pairs(layout), ["4←2", "4←3"]);
  });
  it("seq 4 at or after the last WS of both → valid", () => {
    const layout = layoutOf(ob, [ws(1, { assign: [ref(2)] }), ws(2, { assign: [ref(3)] }), ws(5, { assign: [ref(4)], support: [ref(3)], supMin: 10 })]);
    assert.deepEqual(violations(layout), []);
  });
});

// ── Reproduced AI Suggest layouts ──────────────────────────────────────────

const settingsFor = (mp: number, target: number | null): LayoutSettings =>
  ({ plannedMP: mp, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 5, supportMode: "minutes" });

function reproducedInput(r: ReproducedLayout): OptimizerInput {
  return optimizerInputForStyle(D, r.styleId, r.lineId, settingsFor(r.plannedMP, r.targetOutputPerHour));
}
function reproducedLayout(r: ReproducedLayout, input: OptimizerInput): LayoutInput {
  return {
    ob: input.ob,
    workstations: r.workstations.map(([no, mcType, operator, avMin, supMin, assign, support]) => ({
      id: `ws-${no}`, no, mcType, operator, deviceId: "", avMin, supMin,
      assignOps: assign.map((s) => ref(s)), supportOps: support.map((s) => ref(s)), groups: { assign: [], support: [] },
    })),
    mergeConfigs: r.mergeConfigs.map((wsIds) => ({ id: null, wsIds })),
    settings: { ...input.settings, supportMode: "minutes" },
    performance: { operationHistory: input.operationHistory, machineSkills: input.machineSkills },
    availableOperatorIds: input.operators.filter((o) => o.present).map((o) => o.id),
  };
}

const EXPECTED_PAIRS: Record<string, string[]> = {
  "Hoodie L01 MP 20 maxOutput": ["13←12", "9←6"],
  "Hoodie L01 MP 20 bestSkillFit": ["13←12", "9←6"],
  "T-Shirt L03 MP 15 minManpower": ["6←5"],
};

describe("Reproduced invalid AI Suggest layouts (captured before the fix) are now rejected", () => {
  for (const r of REPRODUCED_INVALID_LAYOUTS) {
    it(`${r.name}: not feasible, and precedence is the ONLY error`, () => {
      const input = reproducedInput(r);
      const layout = reproducedLayout(r, input);
      const e = evaluateLayout(layout, constraintContextFor(input, resolveRules(input.rules)));
      assert.equal(e.feasible, false);
      const errors = [...e.metrics.warnings, ...e.constraints.warnings].filter((w) => w.severity === "error");
      // Captured before the manpower policy: the old Minimum Manpower ignored
      // Planned MP (T-Shirt: 15 planned, fewer used), so that layout ALSO breaks
      // the policy now. Apart from that, precedence is still the only error.
      const policy = errors.filter((w) => w.code === "MANPOWER_BELOW_POLICY" || w.code === "MANPOWER_ABOVE_POLICY");
      assert.equal(policy.length > 0, r.objective === "minManpower", policy.map((w) => w.message).join(" "));
      const others = errors.filter((w) => !policy.includes(w));
      assert.ok(others.length > 0 && others.every((w) => w.code === "PRECEDENCE_VIOLATION"), others.map((w) => w.code).join(","));
      assert.deepEqual(pairs(layout), EXPECTED_PAIRS[r.name]);
      assert.deepEqual(backwardFlows(layout), EXPECTED_PAIRS[r.name]);
      assert.ok(notFeasible(e), "approval is blocked");
    });
    it(`${r.name}: AI Suggest on the same input now returns a feasible layout with no backward flow`, () => {
      let input = reproducedInput(r);
      // Captured when an empty target made Minimum Manpower use Maximum Output's predicted
      // output. Since simplification Phase 3 it needs a typed target: give it that same
      // value explicitly, so the same optimizer path is still checked.
      if (r.objective === "minManpower" && input.settings.targetOutputPerHour === null) {
        const derived = optimizeMaxOutput(input).evaluation?.metrics.kpis.predictedOutput ?? null;
        input = { ...input, settings: { ...input.settings, targetOutputPerHour: derived } };
      }
      const alt = generateAlternatives(input).find((a) => a.objective === r.objective) as LayoutAlternative;
      assert.equal(alt.status, "ok");
      assert.equal(alt.evaluation?.feasible, true);
      assert.deepEqual(backwardFlows(alt.layout as LayoutInput), []);
    });
  }
});

// ── H — the manual board reports the violation ────────────────────────────

describe("H — the manual board detects the precedence violation", () => {
  const input = optimizerInputForStyle(D, "STY-HOOD-03", "L01", settingsFor(20, 100));
  const baseline = optimizeMaxOutput(input);
  const layout = baseline.layout as LayoutInput;
  const ws9 = layout.workstations.find((w) => w.assignOps.some((r) => r.seq === 9));
  const ws6 = layout.workstations.find((w) => w.assignOps.some((r) => r.seq === 6));
  // A later SNLS station (same machine as seq 6, so the board's placement rules allow the move).
  const target = layout.workstations.filter((w) => w.mcType === ws6?.mcType && ws9 && w.no > ws9.no && w.id !== ws6?.id).at(-1);

  it("the scenario exists in the baseline (seq 6 before seq 9, a later same-machine WS)", () => {
    assert.ok(ws6 && ws9 && target && ws6.no < ws9.no);
    assert.equal(baseline.evaluation?.feasible, true);
  });

  it("the board flags seq 9 ← seq 6 and blocks approval", () => {
    assert.ok(ws6 && ws9 && target);
    // Board: placement rules, then the pure edit, then the document evaluation.
    const doc = documentFromAlternative(baseline, {
      layoutId: "l", versionId: "v", at: "2026-12-08T00:00:00.000Z", name: "Hoodie", style: D.styles.find((s) => s.id === "STY-HOOD-03") as (typeof D.styles)[number],
      lineId: "L01", rules: resolveRules(input.rules), context: contextFor(input),
    }) as LayoutDocument;
    const guarded = applyPlacementRules(doc.layout, { kind: "moveOperation", seq: 6, fromWsId: ws6.id, toWsId: target.id }, doc.context.helperMachineTypes);
    assert.equal(guarded.ok, true);
    const edited = applyEdit(doc.layout, (guarded as { ok: true; edit: never }).edit);
    assert.equal(edited.ok, true);
    const boardDoc = { ...doc, layout: (edited as { layout: LayoutInput }).layout };
    const board = evaluateDocument(boardDoc);
    const prec = (e: LayoutEvaluation | null | undefined) => (e?.constraints.warnings ?? []).filter((w) => w.code === "PRECEDENCE_VIOLATION");
    assert.ok(prec(board).some((w) => w.seq === 9 && /predecessor seq 6/.test(w.message)));
    assert.equal(board.feasible, false);
    assert.ok(notFeasible(board), "approval blocked on the board");
    assert.ok(approvalBlockers(boardDoc, board).some((b) => b.code === "NOT_FEASIBLE"));
  });

  it("adding support of seq 6 on a WS after seq 9 is flagged on the board", () => {
    assert.ok(ws9 && target);
    const doc = { layout, rules: resolveRules(input.rules), context: contextFor(input) };
    const guarded = applyPlacementRules(layout, { kind: "addSupport", seq: 6, wsId: target.id, supportMin: 10, supportPcs: 0 }, doc.context.helperMachineTypes);
    assert.equal(guarded.ok, true);
    const edited = applyEdit(layout, (guarded as { ok: true; edit: never }).edit);
    assert.equal(edited.ok, true);
    const e = evaluateDocument({ ...doc, layout: (edited as { layout: LayoutInput }).layout });
    assert.ok(e.constraints.warnings.some((w) => w.code === "PRECEDENCE_VIOLATION" && w.seq === 9));
    assert.equal(e.feasible, false);
  });
});

// ── I — AI support allocation never breaks precedence ──────────────────────

describe("I — AI support allocation respects precedence", () => {
  it("supportWindow: between the last WS of the predecessors and the first WS of the successors", () => {
    // Assembly 1 → 2 → 3; Label 4 is an unrelated feeder op (no predecessor, no successor).
    const ob = [row(1, "P", "Assembly", "SNLS", 0.3), row(2, "X", "Assembly", "SNLS", 0.3), row(3, "S", "Assembly", "SNLS", 0.3), row(4, "L", "Label", "SNLS", 0.3)];
    const graph = buildTaskGraph(ob, resolveRules(undefined).assemblyPartNames, []);
    assert.deepEqual(graph.tasks.get(2)?.preds, [1]);
    assert.deepEqual(graph.tasks.get(2)?.succs, [3]);
    const st = (seq: number, support: number | null = null) => ({ machine: "SNLS", tasks: [{ seq, share: 1 }], load: 0.3, split: null, support: support === null ? null : { seq: support, minutes: 5 } });
    // Stations: 0:[1]  1:[4]  2:[4] + support of 1  3:[2]  4:[3]  5:[3]
    const plan: StationPlan = { cycle: 1, stations: [st(1), st(4), st(4, 1), st(2), st(3), st(3)], units: [[0], [1], [2], [3], [4], [5]] };
    assert.deepEqual(supportWindow(graph, plan, 2), { lo: 2, hi: 4 }, "after the support of 1 on station 2, before 3 on station 4");
    assert.deepEqual(supportWindow(graph, plan, 1), { lo: 0, hi: 3 });
    assert.deepEqual(supportWindow(graph, plan, 3), { lo: 3, hi: 5 });
    assert.deepEqual(supportWindow(graph, plan, 4), { lo: 0, hi: 5 }, "no predecessor or successor: anywhere");
  });

  it("AI Suggest on 5 styles × 4 settings (60 alternatives): every support WS lies in its window, no backward flow, every ok layout feasible", () => {
    let checked = 0;
    let withSupport = 0;
    for (const s of D.styles) {
      const n = s.ob.length;
      for (const [line, mp, target] of [["L01", n, 100], ["L02", n - 2, null], ["L01", Math.ceil(n * 0.7), null], ["L03", n + 3, null]] as const) {
        const input = optimizerInputForStyle(D, s.id, line, settingsFor(mp, target));
        const session = createSession(input);
        assert.ok(!("reason" in session));
        for (const alt of generateAlternatives(input)) {
          checked++;
          const label = `${s.item} ${line} MP${mp} ${alt.objective}`;
          if (alt.status !== "ok") continue;
          assert.equal(alt.evaluation?.feasible, true, label);
          assert.deepEqual(backwardFlows(alt.layout as LayoutInput), [], label);
          const plan = alt.plan as StationPlan;
          plan.stations.forEach((station, i) => {
            if (!station.support) return;
            withSupport++;
            const w = supportWindow(session.graph, plan, station.support.seq);
            assert.ok(i >= w.lo && i <= w.hi, `${label}: support of seq ${station.support.seq} on WS${i + 1} outside WS${w.lo + 1}–WS${w.hi + 1}`);
          });
        }
      }
    }
    assert.equal(checked, 60);
    assert.ok(withSupport > 0, "the sweep exercises support allocation");
  });
});

// ── J — invalid dependencies still produce errors and block AI Suggest ─────

describe("J — invalid dependency values are still errors", () => {
  const base = [row(1, "A", "Assembly", "SNLS", 0.3), row(2, "B", "Assembly", "SNLS", 0.3)];
  const cases: [string, OBOperation[], string][] = [
    ["non-numeric", [base[0] as OBOperation, { ...(base[1] as OBOperation), dep: "x" }], "INVALID_DEPENDENCY"],
    ["self", [base[0] as OBOperation, { ...(base[1] as OBOperation), dep: "2" }], "INVALID_DEPENDENCY"],
    ["unknown seq", [base[0] as OBOperation, { ...(base[1] as OBOperation), dep: "9" }], "INVALID_DEPENDENCY"],
    ["cycle", [{ ...(base[0] as OBOperation), dep: "2" }, { ...(base[1] as OBOperation), dep: "1" }], "PRECEDENCE_CYCLE"],
  ];
  for (const [name, ob, code] of cases) {
    it(`${name}: ${code}, and AI Suggest (wizard engine and saved layout) refuses`, () => {
      const c = new WarningCollector();
      buildPrecedenceGraph(ob, c);
      assert.ok(c.items.some((w) => w.code === code && w.severity === "error"));
      const input = optimizerInputForStyle(D, "STY-POLO-01", "L01", settingsFor(12, null));
      assert.ok("reason" in createSession({ ...input, ob }));
      const blockers = savedSuggestBlockers({
        layout: { ob, workstations: [], mergeConfigs: [], settings: settingsFor(12, null) },
        rules: resolveRules(undefined), context: contextFor(input), manualSmvReviews: [],
      });
      assert.ok(blockers.some((b) => /precedence errors/.test(b)));
    });
  }
});
