// AI Suggest vs two PUBLISHED real layout boards (docs/ai-suggest-improvement/real-data-check.md).
// Teaching / lab examples from Bangladeshi textile sources, not audited factory data:
//  • Basic T-shirt: https://textilesscholars.blogspot.com/2019/08/operation-bulletin-of-basic-t-shirt.html
//    16 operations, 22 people (18 operators + 4 helpers), 7 OL / 6 SNL / 5 FL.
//  • Polo shirt: https://textilestudycenter.com/study-on-line-balancing-for-polo-shirt/ (BUTEX lab report)
//    28 operations, 44 people.
// Same inputs for the board and AI Suggest: published operations, times and machine stock; operation
// order as published (feeder parts inferred); no skill matrix is published, so machine operators are
// 100 % on every machine type and helpers cannot run a machine (the published operator / helper split).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { optimizeMaxOutput, optimizeMinManpower } from "../../optimizer/objectives.ts";
import type { LayoutInput, OBOperation, Workstation } from "../../../../types/pre-production/lineBalancing.types.ts";
import type { OptimizerInput } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

type Op = [seq: number, name: string, part: string, mc: string, smv: number, people: number, dep?: string];
const FREE = new Set(["HELPER", "IRON"]);

const TEE: Op[] = [
  [1, "Care Label Attach With Back Part", "Back", "SNLS", 0.2, 1], [2, "Front & Back Part Match", "Assembly", "HELPER", 0.18, 1, "1"],
  [3, "Shoulder Joining", "Assembly", "OVL", 0.33, 2], [4, "Neck Rib Measure & Cut", "Neck Rib", "HELPER", 0.25, 1],
  [5, "Neck Rib Tack With Body", "Assembly", "SNLS", 0.26, 1, "3,4"], [6, "Neck Rib Joining", "Assembly", "OVL", 0.3, 1],
  [7, "Neck Top Stitch", "Assembly", "FL", 0.25, 1], [8, "Main Label Attach", "Assembly", "SNLS", 0.33, 2],
  [9, "Sleeve Hem", "Sleeve", "FL", 0.3, 1], [10, "Sleeve & Body Match", "Assembly", "HELPER", 0.22, 1, "8,9"],
  [11, "Sleeve Joining", "Assembly", "OVL", 0.42, 2], [12, "Arm Hole Top Stitch", "Assembly", "FL", 0.3, 1],
  [13, "Side Seam", "Assembly", "OVL", 0.57, 2], [14, "Sleeve Close & Open Tack", "Assembly", "SNLS", 0.37, 2],
  [15, "Body Hem", "Assembly", "FL", 0.46, 2], [16, "Final Thread Cut", "Assembly", "HELPER", 0.34, 1],
];
const POLO: Op[] = [
  [1, "Placket position mark", "Front", "HELPER", 0.35, 1], [2, "Placket fusing", "Front", "IRON", 0.39, 1],
  [3, "Both placket joint with body part", "Front", "SNLS", 0.98, 3], [4, "Placket nose tack", "Front", "SNLS", 0.46, 2],
  [5, "Placket raw edge cut", "Front", "SNLS", 0.3, 1], [6, "Lower & upper placket close", "Front", "SNLS", 0.35, 1],
  [7, "Placket Box", "Front", "SNLS", 0.4, 1], [8, "Body Match", "Assembly", "HELPER", 0.3, 1, "7"],
  [9, "Shoulder joint with piping", "Assembly", "OVL", 0.44, 2], [10, "Shoulder top stitch", "Assembly", "FL", 0.45, 2],
  [11, "Collar mark", "Collar", "HELPER", 0.35, 1], [12, "Collar joint", "Assembly", "OVL", 0.9, 3, "10,11"],
  [13, "Neck piping", "Assembly", "FL", 0.44, 2], [14, "Neck top stitch", "Assembly", "SNLS", 0.4, 1],
  [15, "Main Label join", "Assembly", "SNLS", 0.39, 1], [16, "Sleeve match", "Assembly", "HELPER", 0.3, 1],
  [17, "Sleeve joint", "Assembly", "OVL", 0.9, 3], [18, "Thread cut", "Assembly", "HELPER", 0.25, 1],
  [19, "Bottom Hem", "Assembly", "FL", 0.35, 2], [20, "Care label joint", "Assembly", "SNLS", 0.37, 1],
  [21, "Side Seam", "Assembly", "OVL", 0.89, 3], [22, "Side slit tape measure", "Assembly", "HELPER", 0.33, 1],
  [23, "Side slit tape attach", "Assembly", "SNLS", 0.62, 3], [24, "Side slit top stitch", "Assembly", "SNLS", 0.68, 2],
  [25, "Slit security tack", "Assembly", "SNLS", 0.25, 1], [26, "Button attach & hole mark", "Assembly", "HELPER", 0.3, 1],
  [27, "Button hole", "Assembly", "BH", 0.25, 1], [28, "Button attach", "Assembly", "BTN", 0.31, 1],
];

const ob = (ops: Op[]): OBOperation[] =>
  ops.map(([seq, operation, part, mcType, smv, , dep]) => ({ seq, operation, mcType, smv, dep: dep ?? null, isTrainingRequired: false, part: { id: null, partName: part } }));
const inventory = (ops: Op[]) => {
  const inv: Record<string, number> = {};
  for (const o of ops) if (!FREE.has(o[3])) inv[o[3]] = (inv[o[3]] ?? 0) + o[5];
  return inv;
};
const settings = (plannedMP: number, target: number | null = null) =>
  ({ plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 0, supportMode: "minutes" as const });

function inputFor(ops: Op[], plannedMP: number, rules: OptimizerInput["rules"] = {}): OptimizerInput {
  const helpers = ops.filter((o) => FREE.has(o[3])).reduce((s, o) => s + o[5], 0);
  const operators = Array.from({ length: plannedMP }, (_, i) => ({ id: `W${i + 1}`, name: `W${i + 1}`, present: true, trainedOperations: [] }));
  const types = [...new Set(ops.map((o) => o[3]).filter((m) => !FREE.has(m)))];
  return {
    ob: ob(ops), operators,
    machineSkills: operators.slice(0, plannedMP - helpers).flatMap((o) => types.map((mcType) => ({ operatorId: o.id, mcType, performance: 1 }))),
    operationHistory: [], machineInventory: inventory(ops), helperMachineTypes: ["HELPER", "IRON"],
    settings: settings(plannedMP), rules,
  };
}

/** The published board in the engine: each operation on its own workstations (people per operation), in order. */
function publishedBoard(ops: Op[], plannedMP: number): LayoutInput {
  const workstations: Workstation[] = [];
  for (const o of ops) for (let k = 0; k < o[5]; k++) {
    const no = workstations.length + 1;
    workstations.push({ id: `ws-${no}`, no, mcType: o[3], operator: `W${no}`, deviceId: "", avMin: 60, supMin: 0,
      assignOps: [{ seq: o[0], manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }], supportOps: [], groups: { assign: [], support: [] } });
  }
  return { ob: ob(ops), workstations, mergeConfigs: [], settings: settings(plannedMP) };
}

describe("Published basic T-shirt board (22 people) vs AI Suggest", () => {
  const board = evaluateLayout(publishedBoard(TEE, 22), { machineInventory: inventory(TEE), helperMachineTypes: ["HELPER", "IRON"] });
  const ai = optimizeMaxOutput(inputFor(TEE, 22, { manpowerTolerance: 0 }));
  it("the published board: 176.5 pcs/hr, bottleneck Final Thread Cut (one helper, 0.34 min)", () => {
    assert.ok(board.feasible);
    assert.ok(Math.abs((board.metrics.kpis.standardPaceOutput ?? 0) - 60 / 0.34) < 1e-9);
    assert.deepEqual(board.metrics.kpis.bottleneckSeqs, [16]);
  });
  it("AI Suggest, same 22 people: 200 pcs/hr, the flatlock limit of this line (5 FL machines)", () => {
    assert.equal(ai.status, "ok", ai.reason ?? "");
    assert.ok(ai.evaluation?.feasible);
    assert.equal(ai.evaluation?.metrics.kpis.layoutPeople, 22);
    assert.ok(Math.abs((ai.evaluation?.metrics.kpis.standardPaceOutput ?? 0) - 200) < 1e-6);
  });
});

describe("Published polo board (44 people) vs AI Suggest — tied bottlenecks", () => {
  const board = evaluateLayout(publishedBoard(POLO, 44), { machineInventory: inventory(POLO), helperMachineTypes: ["HELPER", "IRON"] });
  it("the published board: 150 pcs/hr, two operations tied at 0.40 (Placket Box, Neck top stitch)", () => {
    assert.ok(board.feasible);
    assert.ok(Math.abs((board.metrics.kpis.standardPaceOutput ?? 0) - 150) < 1e-9);
    assert.deepEqual(board.metrics.kpis.bottleneckSeqs, [7, 14]);
  });
  it("AI Suggest beats the board and a hand fix (153.8 pcs/hr) with no more people", () => {
    // Before the tie-break the search stopped at 150: relieving one of two tied
    // bottlenecks does not raise output, so no single move was accepted.
    const ai = optimizeMaxOutput(inputFor(POLO, 44));
    assert.equal(ai.status, "ok", ai.reason ?? "");
    assert.ok(ai.evaluation?.feasible);
    const k = ai.evaluation!.metrics.kpis;
    assert.ok(k.layoutPeople <= 44, `${k.layoutPeople} people`);
    assert.ok((k.standardPaceOutput ?? 0) > 153.8, `${k.standardPaceOutput} pcs/hr`);
  });
  it("Minimum Manpower meets the board's 150 pcs/hr with fewer people", () => {
    const input = { ...inputFor(POLO, 44, { manpowerTolerance: 0.5 }), settings: settings(44, 150) };
    const mm = optimizeMinManpower(input);
    assert.equal(mm.status, "ok", mm.reason ?? "");
    assert.ok((mm.evaluation?.metrics.kpis.predictedOutput ?? 0) >= 150);
    assert.ok((mm.evaluation?.metrics.kpis.layoutPeople ?? 99) < 44);
  });
});
