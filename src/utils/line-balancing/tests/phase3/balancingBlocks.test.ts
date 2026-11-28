// Phase 3 unit tests — task graph (RPW), station construction, merging and
// exact operator assignment (cross-checked against brute force).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildTaskGraph } from "../../optimizer/taskGraph.ts";
import { buildStations } from "../../optimizer/stationBuilder.ts";
import { mergeUnits } from "../../optimizer/stationMerge.ts";
import {
  bottleneckAssignment,
  createAssignmentContext,
  maximinAssignment,
  perfectMatching,
  predictedUnitCycle,
  rejectReason,
  skillMargin,
} from "../../optimizer/operatorAssignment.ts";
import { resolveRules, DEFAULT_PROVISIONAL_RULES } from "../../optimizer/provisionalRules.ts";
import { seededRandom } from "../../../../static-data/line-balancing/seededRandom.ts";
import type { StationPlan } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { assertClose } from "../lineBalancingFixtures.ts";
import { row, TOY_OB, toyInput } from "./phase3Fixtures.ts";

const rules = resolveRules(undefined);
const graph = buildTaskGraph(TOY_OB, rules.assemblyPartNames, ["HELPER"]);
const INV = { SNLS: 5, OVL: 5, FL: 5 };

describe("Provisional rules", () => {
  it("defaults are the Phase 2 assumptions and are overridable", () => {
    assert.deepEqual(DEFAULT_PROVISIONAL_RULES.assemblyPartNames.sort(), ["ASSEMBLY", "BODY ASSEMBLY", "FINISHING"]);
    assert.equal(DEFAULT_PROVISIONAL_RULES.enforceTraining, true);
    assert.equal(DEFAULT_PROVISIONAL_RULES.minSkillPerformance, 0.7);
    assert.equal(resolveRules({ minSkillPerformance: 0.8 }).minSkillPerformance, 0.8);
    assert.equal(resolveRules({ minSkillPerformance: 0.8 }).maxOperationsPerWorkstation, 3, "other rules keep defaults");
  });
});

describe("Task graph — Ranked Positional Weight", () => {
  it("RPW = own SMV + SMV of every operation that follows (toy example)", () => {
    // A → B → D → E → F ; C → D
    assertClose(graph.tasks.get(1)?.rpw, 0.3 + 0.2 + 0.25 + 0.35 + 0.2);
    assertClose(graph.tasks.get(3)?.rpw, 0.5 + 0.25 + 0.35 + 0.2);
    assertClose(graph.tasks.get(6)?.rpw, 0.2);
    assertClose(graph.styleSmv, 1.8);
  });
  it("marks helper operations as free and reports an invalid SMV", () => {
    assert.equal(graph.tasks.get(6)?.isFree, true);
    assert.equal(graph.tasks.get(1)?.isFree, false);
    const bad = buildTaskGraph([...TOY_OB, row(7, "Bad", "Prep", "SNLS", 0)], rules.assemblyPartNames, []);
    assert.ok(bad.warnings.some((w) => w.code === "INVALID_SMV"));
  });
});

describe("Station construction (RPW heuristic)", () => {
  it("cycle 0.40 → A | C/2 | C/2 | B | D | E | F, as in docs/phase-3 §4.1", () => {
    const built = buildStations(graph, 0.4, rules, INV);
    assert.ok(built.ok);
    assert.deepEqual(built.stations.map((s) => s.tasks.map((t) => t.seq)), [[1], [3], [3], [2], [4], [5], [6]]);
    assert.deepEqual(built.stations.map((s) => s.machine), ["SNLS", "OVL", "OVL", "SNLS", "OVL", "FL", null]);
    assert.equal(built.stations[1]?.split?.count, 2);
    assertClose(built.stations[1]?.load, 0.25);
  });
  it("cycle 0.51 packs A + B on one station and keeps C whole", () => {
    const built = buildStations(graph, 0.51, rules, INV);
    assert.ok(built.ok);
    assert.deepEqual(built.stations.map((s) => s.tasks.map((t) => t.seq)), [[1, 2], [3], [4], [5], [6]]);
  });
  it("never puts two machine types on one station, never exceeds the cycle, respects precedence", () => {
    for (const cycle of [0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 1]) {
      const built = buildStations(graph, cycle, rules, INV);
      assert.ok(built.ok, `cycle ${cycle}`);
      const first = new Map<number, number>();
      built.stations.forEach((st, i) => {
        assert.ok(st.load <= cycle + 1e-9, `load ≤ cycle at ${cycle}`);
        const machines = new Set(st.tasks.map((t) => graph.tasks.get(t.seq)).filter((t) => t && !t.isFree).map((t) => t?.mcType));
        assert.ok(machines.size <= 1, "one machine per station");
        for (const t of st.tasks) first.set(t.seq, Math.min(first.get(t.seq) ?? Infinity, i));
      });
      for (const t of graph.tasks.values()) for (const p of t.preds) assert.ok((first.get(p) ?? 0) <= (first.get(t.seq) ?? 0), `${p} before ${t.seq}`);
    }
  });
  it("respects max operations and max parts per station", () => {
    const one = buildStations(graph, 2, { ...rules, maxOperationsPerWorkstation: 1 }, INV);
    assert.ok(one.ok && one.stations.every((s) => s.tasks.length === 1));
    const parts = buildStations(graph, 2, { ...rules, maxPartsPerWorkstation: 1 }, INV);
    assert.ok(parts.ok && parts.stations.every((s) => new Set(s.tasks.map((t) => graph.tasks.get(t.seq)?.part)).size === 1));
  });
  it("fails with a reason when the machine inventory is too small", () => {
    const built = buildStations(graph, 0.3, rules, { SNLS: 5, OVL: 1, FL: 5 });
    assert.equal(built.ok, false);
    assert.match((built as { reason: string }).reason, /OVL/);
  });
  it("packs a later-ready operation onto the open station of the same machine (one OVL machine suffices)", () => {
    // Y (SNLS 0.4, highest RPW) opens WS1; X (OVL 0.2) opens WS2; Z (OVL 0.2, after Y) joins WS2 (0.4 ≤ 0.45).
    const g = buildTaskGraph([row(1, "X", "P1", "OVL", 0.2), row(2, "Y", "P2", "SNLS", 0.4), row(3, "Z", "P2", "OVL", 0.2)], rules.assemblyPartNames, []);
    const built = buildStations(g, 0.45, rules, { OVL: 1, SNLS: 1 });
    assert.ok(built.ok, "fits with ONE overlock machine");
    assert.ok(built.stations.some((s) => s.tasks.map((t) => t.seq).join() === "1,3"));
  });
});

describe("Merging stations into one-operator units", () => {
  const ctx = createAssignmentContext(graph, toyInput(6), rules);
  it("merges B + F (0.20 + 0.20 = 0.40 ≤ 0.40) to reach 6 operators", () => {
    const built = buildStations(graph, 0.4, rules, INV);
    assert.ok(built.ok);
    const plan: StationPlan = { cycle: 0.4, stations: built.stations, units: built.stations.map((_, i) => [i]) };
    const { units } = mergeUnits(ctx, plan, 0.4, 6);
    assert.equal(units.length, 6);
    assert.ok(units.some((u) => u.join() === "3,6"), "WS4 (B) + WS7 (F)");
  });
  it("never merges split stations or beyond the cycle", () => {
    const built = buildStations(graph, 0.35, rules, INV);
    assert.ok(built.ok);
    const plan: StationPlan = { cycle: 0.35, stations: built.stations, units: built.stations.map((_, i) => [i]) };
    const { units } = mergeUnits(ctx, plan, 0.35, null);
    assert.equal(units.length, 7, "B + F = 0.40 > 0.35, nothing merges");
  });
});

describe("Operator assignment — eligibility", () => {
  const g = buildTaskGraph([row(1, "S1op", "Prep", "SNLS", 0.3), row(2, "TR op", "Prep", "SNLS", 0.2, null, true)], rules.assemblyPartNames, []);
  const plan: StationPlan = { cycle: 1, stations: [
    { machine: "SNLS", tasks: [{ seq: 1, share: 1 }], load: 0.3, split: null, support: null },
    { machine: "SNLS", tasks: [{ seq: 2, share: 1 }], load: 0.2, split: null, support: null },
  ], units: [[0], [1]] };
  const input = {
    ...toyInput(2),
    ob: [],
    operators: [
      { id: "ok", name: "ok", present: true, trainedOperations: ["TR op"] },
      { id: "absent", name: "absent", present: false, trainedOperations: ["TR op"] },
      { id: "weak", name: "weak", present: true, trainedOperations: ["TR op"] },
      { id: "untrained", name: "untrained", present: true, trainedOperations: [] },
    ],
    machineSkills: [
      { operatorId: "ok", mcType: "SNLS", performance: 0.9 },
      { operatorId: "absent", mcType: "SNLS", performance: 0.9 },
      { operatorId: "weak", mcType: "SNLS", performance: 0.69 },
      { operatorId: "untrained", mcType: "SNLS", performance: 0.9 },
    ],
  };
  const ctx = createAssignmentContext(g, input, rules);
  const op = (id: string) => input.operators.find((o) => o.id === id) as (typeof input.operators)[number];
  it("absent, below the skill minimum, and untrained-for-TR are rejected with the reason", () => {
    assert.equal(rejectReason(ctx, plan, [1], op("ok")), null);
    assert.equal(rejectReason(ctx, plan, [1], op("absent")), "absent");
    assert.equal(rejectReason(ctx, plan, [1], op("weak")), "skill");
    assert.equal(rejectReason(ctx, plan, [1], op("untrained")), "training");
    assert.equal(rejectReason(ctx, plan, [0], op("untrained")), null, "no TR op on station 1");
  });
  it("training enforcement is a provisional switch", () => {
    const relaxed = createAssignmentContext(g, input, { ...rules, enforceTraining: false });
    assert.equal(rejectReason(relaxed, plan, [1], op("untrained")), null);
  });
});

describe("Operator assignment — exact matching", () => {
  it("perfectMatching finds a matching via augmenting paths, or null", () => {
    assert.deepEqual(perfectMatching([["a", "b"], ["a"]]), ["b", "a"]);
    assert.equal(perfectMatching([["a"], ["a"]]), null);
  });

  // docs/phase-3 §4.3: S1 (SNLS 0.30), S2 (OVL 0.40); P, Q, R.
  const g = buildTaskGraph([row(1, "S1op", "Prep", "SNLS", 0.3), row(2, "S2op", "Assembly", "OVL", 0.4)], rules.assemblyPartNames, []);
  const plan: StationPlan = { cycle: 0.4, stations: [
    { machine: "SNLS", tasks: [{ seq: 1, share: 1 }], load: 0.3, split: null, support: null },
    { machine: "OVL", tasks: [{ seq: 2, share: 1 }], load: 0.4, split: null, support: null },
  ], units: [[0], [1]] };
  const input = {
    ...toyInput(2),
    ob: [],
    operators: ["P", "Q", "R"].map((id) => ({ id, name: id, present: true, trainedOperations: [] })),
    machineSkills: [
      { operatorId: "P", mcType: "SNLS", performance: 1.1 }, { operatorId: "P", mcType: "OVL", performance: 0.75 },
      { operatorId: "Q", mcType: "OVL", performance: 0.72 }, { operatorId: "R", mcType: "OVL", performance: 0.95 },
    ],
    operationHistory: [{ operatorId: "P", seq: 1, performance: 1.1, sampleCount: 50 }, { operatorId: "Q", seq: 2, performance: 1.2, sampleCount: 40 }],
  };
  const ctx = createAssignmentContext(g, input, rules);
  it("predicted unit cycle = load ÷ performance (history ≥ 30 → skill → 1.0)", () => {
    assertClose(predictedUnitCycle(ctx, plan, [0], "P"), 0.3 / 1.1);
    assertClose(predictedUnitCycle(ctx, plan, [1], "Q"), 0.4 / 1.2);
    assertClose(predictedUnitCycle(ctx, plan, [1], "R"), 0.4 / 0.95);
    assertClose(skillMargin(ctx, plan, [1], "Q"), 0.02);
  });
  it("bottleneck assignment: P → S1, Q → S2 (max CT 0.333)", () => {
    const a = bottleneckAssignment(ctx, plan);
    assert.deepEqual(a?.assignment, ["P", "Q"]);
    assertClose(a?.maxCycle, 0.4 / 1.2);
  });
  it("maximin under a 5 % output floor keeps Q; under 25 % it picks R (margin 0.25)", () => {
    assert.deepEqual(maximinAssignment(ctx, plan, 60 / 171)?.assignment, ["P", "Q"]);
    const relaxed = maximinAssignment(ctx, plan, 60 / 135);
    assert.deepEqual(relaxed?.assignment, ["P", "R"]);
    assertClose(relaxed?.minMargin, 0.25);
  });

  it("is exact: equals brute force on 40 random small instances", () => {
    const rand = seededRandom(7);
    for (let trial = 0; trial < 40; trial++) {
      const units = 2 + Math.floor(rand() * 3);
      const ops = units + Math.floor(rand() * 3);
      const tasks = Array.from({ length: units }, (_, i) => row(i + 1, `T${i + 1}`, `P${i + 1}`, "SNLS", 0.2 + rand() * 0.5));
      const gg = buildTaskGraph(tasks, rules.assemblyPartNames, []);
      const pl: StationPlan = { cycle: 1, stations: tasks.map((t) => ({ machine: "SNLS", tasks: [{ seq: t.seq, share: 1 }], load: t.smv, split: null, support: null })), units: tasks.map((_, i) => [i]) };
      const operators = Array.from({ length: ops }, (_, i) => ({ id: `O${i}`, name: `O${i}`, present: true, trainedOperations: [] }));
      const skills = operators.map((o) => ({ operatorId: o.id, mcType: "SNLS", performance: 0.6 + rand() * 0.6 }));
      const c = createAssignmentContext(gg, { ...toyInput(units), ob: tasks, operators, machineSkills: skills, operationHistory: [] }, rules);
      // brute force over injective assignments
      let bestMax = Infinity;
      let bestMargin = -Infinity;
      const rec = (u: number, used: Set<string>, mx: number, mn: number) => {
        if (u === units) { bestMax = Math.min(bestMax, mx); bestMargin = Math.max(bestMargin, mn); return; }
        for (const o of operators) {
          if (used.has(o.id) || rejectReason(c, pl, [u], o) !== null) continue;
          used.add(o.id);
          rec(u + 1, used, Math.max(mx, predictedUnitCycle(c, pl, [u], o.id)), Math.min(mn, skillMargin(c, pl, [u], o.id)));
          used.delete(o.id);
        }
      };
      rec(0, new Set(), 0, Infinity);
      const a = bottleneckAssignment(c, pl);
      const m = maximinAssignment(c, pl, Infinity);
      if (bestMax === Infinity) { assert.equal(a, null); continue; }
      assertClose(a?.maxCycle, bestMax, `trial ${trial} bottleneck`);
      assertClose(m?.minMargin, bestMargin, `trial ${trial} maximin`);
    }
  });
});
