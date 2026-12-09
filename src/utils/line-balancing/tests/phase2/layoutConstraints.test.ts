// Phase 2 — every layout constraint is detected, and a valid layout has none.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { validateLayoutConstraints, type ConstraintContext } from "../../layoutConstraints.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import type { LayoutInput, OBOperation, WarningCode } from "../../../../types/pre-production/lineBalancing.types.ts";
import { ref, ws } from "../lineBalancingFixtures.ts";

const row = (seq: number, operation: string, part: string, mcType: string, smv: number, tr = false, dep: string | null = null): OBOperation =>
  ({ seq, operation, mcType, smv, dep, isTrainingRequired: tr, part: { id: null, partName: part } });

/** Collar 1→2 (2 needs training), Shoulder Join 3, Collar Attach 4 after 2 and 3, Thread Trim 5. */
const OB: OBOperation[] = [
  row(1, "Collar Make", "Collar", "SNLS", 0.3),
  row(2, "Collar Topstitch", "Collar", "SNLS", 0.25, true),
  row(3, "Shoulder Join", "Assembly", "OVL", 0.3),
  row(4, "Collar Attach", "Assembly", "SNLS", 0.5, false, "2,3"),
  row(5, "Thread Trim", "Finishing", "HELPER", 0.2),
];

const validLayout = (): LayoutInput => ({
  ob: OB.map((o) => ({ ...o })),
  workstations: [
    ws(1, { assign: [ref(1), ref(2)], mcType: "SNLS", operator: "A" }),
    ws(2, { assign: [ref(3)], mcType: "OVL", operator: "B" }),
    ws(3, { assign: [ref(4)], mcType: "SNLS", operator: "C" }),
    ws(4, { assign: [ref(5)], mcType: "HELPER", operator: "D" }),
  ],
  mergeConfigs: [],
  settings: { plannedMP: 4, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 0, supportMode: "minutes" },
});

const context = (over: Partial<ConstraintContext> = {}): ConstraintContext => ({
  machineInventory: { SNLS: 2, OVL: 1 },
  trainedOperations: new Map([["A", new Set(["Collar Topstitch"])]]),
  machineSkills: [
    { operatorId: "A", mcType: "SNLS", performance: 0.9 },
    { operatorId: "B", mcType: "OVL", performance: 0.95 },
    { operatorId: "C", mcType: "SNLS", performance: 0.8 },
  ],
  ...over,
});

const codesOf = (layout: LayoutInput, ctx = context()) => validateLayoutConstraints(layout, ctx).warnings.map((w) => w.code);
const has = (layout: LayoutInput, code: WarningCode, ctx = context()) => codesOf(layout, ctx).includes(code);

describe("Constraints — a valid layout", () => {
  it("has no errors and reports the machines it uses", () => {
    const report = validateLayoutConstraints(validLayout(), context());
    assert.equal(report.errorCount, 0);
    assert.deepEqual(report.warnings, []);
    assert.deepEqual(report.machinesUsed, { SNLS: 2, OVL: 1 });
  });
  it("is feasible through evaluateLayout (metrics + constraints)", () => {
    const result = evaluateLayout({ ...validLayout(), availableOperatorIds: ["A", "B", "C", "D"] }, context());
    assert.equal(result.feasible, true);
    assert.ok(result.metrics.kpis.standardPaceOutput !== null);
  });
  it("does not modify the layout", () => {
    const layout = validLayout();
    const before = JSON.stringify(layout);
    validateLayoutConstraints(layout, context());
    assert.equal(JSON.stringify(layout), before);
  });
});

describe("Constraints — machine type", () => {
  it("an SNLS op on an OVL station is a mismatch", () => {
    const layout = validLayout();
    layout.workstations[1] = ws(2, { assign: [ref(3), ref(4)], mcType: "OVL", operator: "B" });
    layout.workstations.splice(2, 1);
    const report = validateLayoutConstraints(layout, context());
    assert.ok(report.warnings.some((w) => w.code === "MACHINE_TYPE_MISMATCH" && w.seq === 4 && w.wsNo === 2 && w.mcType === "SNLS"));
  });
  it("without a WS machine, the first machine op sets it (v3 rule); a different machine op mismatches", () => {
    const layout = validLayout();
    layout.workstations[1] = ws(2, { assign: [ref(3), ref(4)], operator: "B" });
    assert.ok(has(layout, "MACHINE_TYPE_MISMATCH"));
  });
  it("helper / free operations may join any machine station", () => {
    const layout = validLayout();
    layout.workstations[2] = ws(3, { assign: [ref(4), ref(5)], mcType: "SNLS", operator: "C" });
    layout.workstations.splice(3, 1);
    assert.ok(!has(layout, "MACHINE_TYPE_MISMATCH"));
  });
  it("a machine op on a HELPER station is a mismatch", () => {
    const layout = validLayout();
    layout.workstations[3] = ws(4, { assign: [ref(5), ref(4)], mcType: "HELPER", operator: "D" });
    assert.ok(has(layout, "MACHINE_TYPE_MISMATCH"));
  });
});

describe("Constraints — machine inventory", () => {
  it("2 SNLS stations on a line with 1 SNLS machine is exceeded", () => {
    const report = validateLayoutConstraints(validLayout(), context({ machineInventory: { SNLS: 1, OVL: 1 } }));
    assert.ok(report.warnings.some((w) => w.code === "MACHINE_INVENTORY_EXCEEDED" && w.mcType === "SNLS"));
  });
  it("a machine type missing from the inventory counts as 0 machines", () => {
    assert.ok(has(validLayout(), "MACHINE_INVENTORY_EXCEEDED", context({ machineInventory: { SNLS: 5 } })));
  });
  it("not checked when no inventory is given", () => {
    assert.ok(!has(validLayout(), "MACHINE_INVENTORY_EXCEEDED", context({ machineInventory: null })));
  });
});

describe("Constraints — precedence order on the line", () => {
  it("Collar Attach on WS1 before Collar Topstitch on WS3 is a violation", () => {
    const layout = validLayout();
    layout.workstations[0] = ws(1, { assign: [ref(4)], mcType: "SNLS", operator: "C" });
    layout.workstations[2] = ws(3, { assign: [ref(1), ref(2)], mcType: "SNLS", operator: "A" });
    const report = validateLayoutConstraints(layout, context());
    assert.ok(report.warnings.some((w) => w.code === "PRECEDENCE_VIOLATION" && w.seq === 4));
  });
  it("a predecessor on the same WS is allowed", () => {
    assert.ok(!has(validLayout(), "PRECEDENCE_VIOLATION"), "ops 1 → 2 share WS1");
  });
  it("invalid dependencies and cycles are reported as errors", () => {
    const layout = validLayout();
    layout.ob[0] = { ...layout.ob[0] as OBOperation, dep: "4" }; // 1 ← 4 ← 2 ← 1
    assert.ok(has(layout, "PRECEDENCE_CYCLE"));
  });
});

describe("Constraints — operator training and skill", () => {
  it("a TR op with an untrained operator is an error", () => {
    const report = validateLayoutConstraints(validLayout(), context({ trainedOperations: new Map() }));
    assert.ok(report.warnings.some((w) => w.code === "TRAINING_REQUIRED_UNQUALIFIED" && w.seq === 2 && w.operatorId === "A"));
  });
  it("training is not checked for unstaffed stations or when no training data is given", () => {
    const layout = validLayout();
    layout.workstations[0] = ws(1, { assign: [ref(1), ref(2)], mcType: "SNLS", operator: "" });
    assert.ok(!has(layout, "TRAINING_REQUIRED_UNQUALIFIED", context({ trainedOperations: new Map() })));
    assert.ok(!has(validLayout(), "TRAINING_REQUIRED_UNQUALIFIED", context({ trainedOperations: null })));
  });
  it("machine skill below 0.70 is an error; exactly 0.70 is accepted", () => {
    const low = context({ machineSkills: [...(context().machineSkills ?? []).filter((s) => s.operatorId !== "C"), { operatorId: "C", mcType: "SNLS", performance: 0.65 }] });
    assert.ok(has(validLayout(), "SKILL_BELOW_THRESHOLD", low));
    const edge = context({ machineSkills: [...(context().machineSkills ?? []).filter((s) => s.operatorId !== "C"), { operatorId: "C", mcType: "SNLS", performance: 0.7 }] });
    assert.ok(!has(validLayout(), "SKILL_BELOW_THRESHOLD", edge));
  });
  it("missing skill data is an error by default (the same rule AI Suggest applies)", () => {
    const report = validateLayoutConstraints(validLayout(), context({ machineSkills: [] }));
    assert.ok(report.warnings.some((w) => w.code === "MISSING_SKILL_DATA" && w.severity === "error"));
    assert.ok(report.errorCount > 0);
  });
  it("missing skill data is info only when the rules allow it", () => {
    const report = validateLayoutConstraints(validLayout(), context({ machineSkills: [], limits: { allowMissingSkill: true } }));
    assert.ok(report.warnings.some((w) => w.code === "MISSING_SKILL_DATA" && w.severity === "info"));
    assert.equal(report.errorCount, 0);
  });
  it("the threshold is configurable", () => {
    assert.ok(has(validLayout(), "SKILL_BELOW_THRESHOLD", context({ limits: { minSkillPerformance: 0.85 } })), "C has 0.80");
  });
});

describe("Constraints — workstation shape limits", () => {
  it("more than 3 operations on one WS is an error (limit configurable)", () => {
    const layout = validLayout();
    layout.workstations[0] = ws(1, { assign: [ref(1), ref(2), ref(4)], support: [ref(5)], mcType: "SNLS", operator: "A" });
    assert.ok(has(layout, "MAX_OPERATIONS_PER_WORKSTATION"));
    assert.ok(!has(layout, "MAX_OPERATIONS_PER_WORKSTATION", context({ limits: { maxOperationsPerWorkstation: 4 } })));
  });
  it("more than 2 parts on one WS is an error", () => {
    const layout = validLayout();
    layout.workstations[0] = ws(1, { assign: [ref(1), ref(4)], support: [ref(5)], mcType: "SNLS", operator: "A" });
    assert.ok(has(layout, "MAX_PARTS_PER_WORKSTATION"), "Collar + Assembly + Finishing");
  });
});

describe("evaluateLayout — feasibility gate", () => {
  it("a constraint error makes the layout infeasible", () => {
    const layout = validLayout();
    layout.workstations[0] = ws(1, { assign: [ref(4)], mcType: "SNLS", operator: "C" });
    layout.workstations[2] = ws(3, { assign: [ref(1), ref(2)], mcType: "SNLS", operator: "A" });
    assert.equal(evaluateLayout(layout, context()).feasible, false);
  });
  it("a minute-rule violation makes the layout infeasible even with no constraint error", () => {
    const layout = validLayout();
    layout.workstations[1] = { ...ws(2, { assign: [ref(3)], mcType: "OVL", operator: "B" }), assignMin: 70 };
    const result = evaluateLayout(layout, context());
    assert.equal(result.constraints.errorCount, 0);
    assert.equal(result.feasible, false);
  });
  it("an absent operator makes the layout infeasible", () => {
    assert.equal(evaluateLayout({ ...validLayout(), availableOperatorIds: ["A", "B", "C"] }, context()).feasible, false);
  });
});
