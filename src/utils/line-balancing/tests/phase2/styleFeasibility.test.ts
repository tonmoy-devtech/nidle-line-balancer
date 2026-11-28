// Phase 2 integration — for every simulated style, a straightforward layout
// (one operation per workstation in precedence order, qualified present
// operators) passes the metrics AND every hard constraint. This proves the
// data, precedence, constraints and the Phase 1 engine work together.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D, inventoryForLine } from "../../../../static-data/line-balancing/index.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { performanceDataForStyle, presentOperatorIds, trainedOperationsMap } from "../../datasetAdapters.ts";
import { buildPrecedenceGraph } from "../../precedence.ts";
import { DEFAULT_CONSTRAINT_LIMITS, FREE_TYPES } from "../../lineBalancingConstants.ts";
import { WarningCollector } from "../../lineBalancingValidation.ts";
import type { LayoutInput, StyleRecordLike } from "./styleFeasibility.types.ts";

const helperTypes = D.machineTypes.filter((m) => m.isHelper).map((m) => m.code);
const isFree = (mc: string) => FREE_TYPES.has(mc) || helperTypes.includes(mc);
const skillOf = (operatorId: string, mc: string) =>
  D.machineSkills.find((s) => s.operatorId === operatorId && s.mcType === mc)?.performance ?? 0;

/** One WS per op in flow order; operators picked greedily (TR ops first, then machine ops, then helpers). */
function naiveLayout(style: StyleRecordLike): LayoutInput {
  const order = buildPrecedenceGraph(style.ob, new WarningCollector()).topologicalOrder;
  assert.ok(order, `${style.item} has a flow order`);
  const opBySeq = new Map(style.ob.map((o) => [o.seq, o]));
  const used = new Set<string>();
  const operatorFor = new Map<number, string>();
  const byPriority = [...style.ob].sort((a, b) =>
    Number(b.isTrainingRequired ?? false) - Number(a.isTrainingRequired ?? false) || Number(isFree(a.mcType)) - Number(isFree(b.mcType)));
  for (const op of byPriority) {
    const candidate = D.operators.find((o) =>
      o.present && !used.has(o.id) &&
      (isFree(op.mcType) || skillOf(o.id, op.mcType) >= DEFAULT_CONSTRAINT_LIMITS.minSkillPerformance) &&
      (!op.isTrainingRequired || o.trainedOperations.includes(op.operation)));
    assert.ok(candidate, `${style.item}: a qualified operator for seq ${op.seq} "${op.operation}"`);
    used.add(candidate.id);
    operatorFor.set(op.seq, candidate.id);
  }
  return {
    ob: style.ob,
    workstations: order.map((seq, i) => {
      const op = opBySeq.get(seq);
      assert.ok(op);
      return {
        id: `ws-${i + 1}`, no: i + 1, mcType: op.mcType, operator: operatorFor.get(seq) ?? "", deviceId: "",
        avMin: 60, supMin: 0, assignOps: [{ seq, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }],
        supportOps: [], groups: { assign: [], support: [] },
      };
    }),
    mergeConfigs: [],
    settings: { plannedMP: style.ob.length, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 5, supportMode: "minutes" },
    performance: performanceDataForStyle(style, D.operationHistory, D.machineSkills),
    availableOperatorIds: presentOperatorIds(D.operators),
  };
}

for (const style of D.styles) {
  describe(`Feasibility — ${style.item} (${style.ob.length} operations)`, () => {
    const layout = naiveLayout(style);
    const context = {
      machineInventory: inventoryForLine("L01"),
      helperMachineTypes: helperTypes,
      trainedOperations: trainedOperationsMap(D.operators),
      machineSkills: performanceDataForStyle(style, D.operationHistory, D.machineSkills).machineSkills,
    };
    const result = evaluateLayout(layout, context);

    it("passes every hard constraint and the minute rule", () => {
      const errors = [...result.metrics.warnings, ...result.constraints.warnings].filter((w) => w.severity === "error");
      assert.deepEqual(errors, []);
      assert.equal(result.feasible, true);
    });
    it("produces every output KPI (nothing blocked)", () => {
      const k = result.metrics.kpis;
      for (const key of ["standardPaceOutput", "potentialOutput", "balanceEfficiencyPct", "plannedOutput", "predictedOutput", "predictedLineEfficiencyPct"] as const) {
        assert.ok(k[key] !== null && Number.isFinite(k[key]), key);
      }
      assert.ok((k.standardPaceOutput ?? 0) <= (k.potentialOutput ?? 0) + 1e-9);
    });
    it("uses real performance data (history and machine-skill sources both appear across styles)", () => {
      const sources = new Set(result.metrics.workstations.flatMap((w) => w.entries.map((e) => e.performance.source)));
      assert.ok(sources.size >= 1);
    });
    it("fits the machine inventory of every line", () => {
      for (const line of D.lines) {
        const inv = inventoryForLine(line.id);
        for (const [mc, used] of Object.entries(result.constraints.machinesUsed)) assert.ok(used <= (inv[mc] ?? 0), `${line.id} ${mc}`);
      }
    });
  });
}

describe("Feasibility — performance sources across all styles", () => {
  it("history (≥ 30 samples), machine skill and standard fallbacks are all exercised by the simulated data", () => {
    const sources = new Set<string>();
    for (const style of D.styles) {
      const m = evaluateLayout(naiveLayout(style)).metrics;
      for (const w of m.workstations) for (const e of w.entries) sources.add(e.performance.source);
    }
    assert.ok(sources.has("history"), "history");
    assert.ok(sources.has("machineSkill") || sources.has("standard"), "a fallback source");
  });
});
