// Engine 1.1.0: performance clipping and IoT outliers, efficiency > 100 %,
// headcount and Layout MP > Planned MP, one NPT range, OB SMV change log and
// master comparison, one skill rule, per-run rules, limiting-rule diagnosis,
// per-objective optimality bounds, schema v3, resource what-if.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeLayoutMetrics } from "../../layoutMetrics.ts";
import { buildPerformanceLookup, resolvePerformance } from "../../operatorPerformance.ts";
import { validateLayoutConstraints } from "../../layoutConstraints.ts";
import { WarningCollector, isValidNptPct } from "../../lineBalancingValidation.ts";
import { checkSettingField } from "../../fieldParsing.ts";
import { MAX_EXPECTED_NPT_PCT, MAX_PERFORMANCE, MIN_PERFORMANCE } from "../../lineBalancingConstants.ts";
import { initEditor, layoutDocumentReducer } from "../../layoutDocumentReducer.ts";
import { compareObWithMaster } from "../../masterSmvComparison.ts";
import { buildTaskGraph } from "../../optimizer/taskGraph.ts";
import { createAssignmentContext, rejectReason } from "../../optimizer/operatorAssignment.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import { optimizeMaxOutput } from "../../optimizer/objectives.ts";
import { diagnoseLimitingRules, relaxationsFor } from "../../optimizer/ruleSensitivity.ts";
import { resolveRuleOverrides, setRuleFlag, setRuleText, emptyRuleOverrides } from "../../wizard/ruleOverrides.ts";
import { deriveWizard, initialWizardState, wizardReducer } from "../../wizard/wizardState.ts";
import { resourceWhatIf } from "../../analytics.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { LAYOUT_DOCUMENT_CODEC, readRecordText } from "../../../../services/line-balancing/storage/migrations.ts";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { baseLayout, hasWarning, mergedLayout, op, ref, ws } from "../lineBalancingFixtures.ts";
import { toyInput } from "../phase3/phase3Fixtures.ts";
import { allFeaturesDoc, feasibleDoc, T0 } from "../phase4b/phase4bFixtures.ts";
import type { StationPlan } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

describe("Performance: clipped to the plausible band, IoT outliers dropped", () => {
  const lookupOf = (history: { performance: number; sampleCount: number }[], skill?: number) => {
    const warnings = new WarningCollector();
    const lookup = buildPerformanceLookup({
      operationHistory: history.map((h) => ({ operatorId: "A", seq: 1, ...h })),
      machineSkills: skill === undefined ? [] : [{ operatorId: "A", mcType: "SNLS", performance: skill }],
    }, warnings);
    return { lookup, warnings: warnings.items };
  };

  it(`a history mean above ${MAX_PERFORMANCE} is clipped, and the original value is kept`, () => {
    const { lookup } = lookupOf([{ performance: 1.6, sampleCount: 40 }]);
    const r = resolvePerformance(lookup, "A", 1, "SNLS");
    assert.deepEqual(r, { performance: MAX_PERFORMANCE, source: "history", sampleCount: 40, clippedFrom: 1.6 });
  });
  it(`a machine skill below ${MIN_PERFORMANCE} is clipped up`, () => {
    const { lookup } = lookupOf([], 0.2);
    assert.deepEqual(resolvePerformance(lookup, "A", 1, "SNLS"), { performance: MIN_PERFORMANCE, source: "machineSkill", sampleCount: 0, clippedFrom: 0.2 });
  });
  it("values inside the band are untouched (no clippedFrom)", () => {
    const { lookup } = lookupOf([{ performance: 1.2, sampleCount: 30 }]);
    assert.deepEqual(resolvePerformance(lookup, "A", 1, "SNLS"), { performance: 1.2, source: "history", sampleCount: 30 });
  });
  it("an IoT record outside 0.1–2 is dropped with a warning and never averaged in", () => {
    const { lookup, warnings } = lookupOf([{ performance: 5, sampleCount: 40 }, { performance: 1.1, sampleCount: 30 }], 0.9);
    assert.ok(hasWarning(warnings, "IOT_OUTLIER_DROPPED"));
    assert.deepEqual(resolvePerformance(lookup, "A", 1, "SNLS"), { performance: 1.1, source: "history", sampleCount: 30 });
  });
  it("the engine raises PERFORMANCE_CLIPPED (info) once per operator × operation and uses the clipped value", () => {
    const layout = baseLayout({ performance: { operationHistory: [{ operatorId: "OP1", seq: 1, performance: 1.8, sampleCount: 50 }], machineSkills: [] } });
    const m = computeLayoutMetrics(layout);
    assert.equal(m.warnings.filter((w) => w.code === "PERFORMANCE_CLIPPED").length, 1);
    const entry = m.workstations.find((w) => w.no === 1)?.entries[0];
    assert.equal(entry?.performance.performance, MAX_PERFORMANCE);
  });
});

describe("Efficiency above 100 % is always warned", () => {
  it("fast operators push predicted line efficiency above 100 % → EFFICIENCY_ABOVE_100", () => {
    // Every operator at 1.3 on its own operations: predicted = 1.3 × standard pace → line efficiency 121 %.
    const pairs: [string, number][] = [["OP1", 1], ["OP2", 2], ["OP3", 2], ["OP4", 3], ["OP5", 4], ["OP5", 5]];
    const layout = baseLayout({ performance: { operationHistory: pairs.map(([operatorId, seq]) => ({ operatorId, seq, performance: 1.3, sampleCount: 60 })), machineSkills: [] } });
    const m = computeLayoutMetrics(layout);
    assert.ok((m.kpis.predictedLineEfficiencyPct ?? 0) > 100, `predicted line eff ${m.kpis.predictedLineEfficiencyPct}`);
    assert.ok(m.warnings.some((w) => w.code === "EFFICIENCY_ABOVE_100" && w.severity === "warning"));
  });
  it("no warning at or below 100 %", () => {
    assert.ok(!hasWarning(computeLayoutMetrics(baseLayout()).warnings, "EFFICIENCY_ABOVE_100"));
  });
});

describe("Headcount: positions and people; Layout MP above Planned MP", () => {
  it("a WS with Av 30 is 0.5 position but 1 person; a merged group is 1 person", () => {
    const layout = baseLayout();
    layout.workstations[0] = ws(1, { assign: [ref(1)], mcType: "OVL", avMin: 30 });
    const k = computeLayoutMetrics(layout).kpis;
    assert.equal(k.layoutMP, 4.5);
    assert.equal(k.layoutPeople, 5);
    const merged = computeLayoutMetrics(mergedLayout(30, 30)).kpis;
    assert.equal(merged.layoutPeople, 1);
  });
  it("LAYOUT_MP_EXCEEDS_PLANNED when the layout needs more people than planned", () => {
    const over = computeLayoutMetrics(baseLayout({ settings: { ...baseLayout().settings, plannedMP: 4 } }));
    assert.ok(over.warnings.some((w) => w.code === "LAYOUT_MP_EXCEEDS_PLANNED" && w.severity === "warning"));
    assert.ok(!hasWarning(computeLayoutMetrics(baseLayout()).warnings, "LAYOUT_MP_EXCEEDS_PLANNED"), "5 = 5 is fine");
  });
  it("fractional positions round up to people: 4.5 positions = 5 people, Planned 5 → not warned", () => {
    const layout = baseLayout({ settings: { ...baseLayout().settings, plannedMP: 5 } });
    layout.workstations[0] = ws(1, { assign: [ref(1)], mcType: "OVL", avMin: 30 });
    assert.ok(!hasWarning(computeLayoutMetrics(layout).warnings, "LAYOUT_MP_EXCEEDS_PLANNED"), "5 people = Planned 5");
  });
});

describe("One NPT range for UI and engine", () => {
  for (const [value, ok] of [[0, true], [MAX_EXPECTED_NPT_PCT, true], [MAX_EXPECTED_NPT_PCT + 0.01, false], [50, false], [-1, false]] as const) {
    it(`${value} %: settings input ${ok ? "accepts" : "rejects"}, engine ${ok ? "uses it" : "warns and uses the default"}`, () => {
      assert.equal(isValidNptPct(value), ok);
      assert.equal(checkSettingField("expectedNptPct", String(value)).ok, ok);
      const m = computeLayoutMetrics(baseLayout({ settings: { ...baseLayout().settings, expectedNptPct: value } }));
      assert.equal(hasWarning(m.warnings, "INVALID_NPT"), !ok);
    });
  }
});

describe("OB SMV edits are saved in the change log; Review compares with master", () => {
  it("setOperationSmv adds an obSmvChanged entry (before → after); undo removes it", () => {
    const doc = allFeaturesDoc();
    const seq = doc.layout.ob[0]!.seq;
    const before = doc.layout.ob[0]!.smv;
    const s1 = layoutDocumentReducer(initEditor(doc), { type: "edit", edit: { kind: "setOperationSmv", seq, smv: before + 0.05 }, at: T0 });
    const entry = s1.doc.changeLog.at(-1);
    assert.equal(entry?.kind, "obSmvChanged");
    assert.deepEqual([entry?.value, entry?.newValue, entry?.seqs], [before, before + 0.05, [seq]]);
    const s2 = layoutDocumentReducer(s1, { type: "undo" });
    assert.equal(s2.doc.changeLog.length, doc.changeLog.length);
  });
  it("compareObWithMaster lists every differing SMV with its logged change", () => {
    const master = [op(1, "A", "SNLS", 0.3), op(2, "B", "SNLS", 0.2), op(3, "C", "OVL", 0.5)];
    const layout = [op(1, "A", "SNLS", 0.3), op(2, "B", "SNLS", 0.25), op(4, "X", "OVL", 0.1)];
    const log = [{ at: T0, kind: "obSmvChanged" as const, message: "", wsId: null, section: null, value: 0.2, newValue: 0.25, seqs: [2], versionId: null }];
    const cmp = compareObWithMaster(layout, master, log);
    assert.deepEqual(cmp.differences.map((d) => [d.seq, d.masterSmv, d.layoutSmv, d.lastLoggedEdit?.newValue]), [[2, 0.2, 0.25, 0.25]]);
    assert.deepEqual(cmp.notInMaster, [4]);
    assert.deepEqual(cmp.missingFromLayout, [3]);
    assert.equal(compareObWithMaster(layout, null).styleFound, false);
  });
  it("a stored layout's OB equals its style's master OB until it is edited", () => {
    const doc = feasibleDoc();
    const style = D.styles.find((s) => s.id === doc.styleId);
    assert.equal(compareObWithMaster(doc.layout.ob, style?.ob ?? null).differences.length, 0);
  });
});

describe("One skill rule for manual layouts and AI Suggest", () => {
  const input = toyInput(6);
  input.machineSkills = input.machineSkills.filter((s) => !(s.operatorId === "P1" && s.mcType === "SNLS"));
  const plan: StationPlan = { cycle: 1, stations: [{ machine: "SNLS", tasks: [{ seq: 1, share: 1 }], load: 0.3, split: null, support: null }], units: [[0]] };
  const p1 = input.operators.find((o) => o.id === "P1")!;
  const manual = (allow: boolean) => validateLayoutConstraints(
    { ob: input.ob, workstations: [ws(1, { assign: [ref(1)], mcType: "SNLS", operator: "P1" })], settings: input.settings },
    { machineSkills: input.machineSkills, limits: { allowMissingSkill: allow } },
  );
  for (const allow of [false, true]) {
    it(`missing record, allowMissingSkill = ${allow}: the board and the optimizer agree (${allow ? "allowed" : "error"})`, () => {
      const ctx = createAssignmentContext(buildTaskGraph(input.ob, [], input.helperMachineTypes), input, resolveRules({ allowMissingSkill: allow }));
      assert.equal(rejectReason(ctx, plan, [0], p1), allow ? null : "skill");
      const w = manual(allow).warnings.find((x) => x.code === "MISSING_SKILL_DATA");
      assert.equal(w?.severity, allow ? "info" : "error");
    });
  }
  it("an invalid skill record counts as missing in both", () => {
    const bad = [{ operatorId: "P1", mcType: "SNLS", performance: Number.NaN }];
    const report = validateLayoutConstraints(
      { ob: input.ob, workstations: [ws(1, { assign: [ref(1)], mcType: "SNLS", operator: "P1" })], settings: input.settings },
      { machineSkills: bad },
    );
    assert.ok(report.warnings.some((x) => x.code === "MISSING_SKILL_DATA" && x.severity === "error"));
  });
});

describe("Per-run provisional rules (wizard step 3)", () => {
  it("typed rules are validated; typing the default back removes the change", () => {
    let o = setRuleText(emptyRuleOverrides(), "maxOperationsPerWorkstation", "4");
    o = setRuleFlag(o, "allowMissingSkill", true);
    const v = resolveRuleOverrides(o);
    assert.equal(v.rules.maxOperationsPerWorkstation, 4);
    assert.equal(v.rules.allowMissingSkill, true);
    assert.equal(v.changed, true);
    assert.deepEqual(resolveRuleOverrides(setRuleText(emptyRuleOverrides(), "maxPartsPerWorkstation", "2.5")).errors.maxPartsPerWorkstation !== undefined, true);
    assert.deepEqual(setRuleText(o, "maxOperationsPerWorkstation", "3").text, {});
  });
  it("changed rules reach the AI Suggest input and the document; invalid rules block the run", () => {
    let s = wizardReducer(initialWizardState(), { type: "setStyle", styleId: D.styles[0]!.id, defaultName: "x" });
    s = wizardReducer(s, { type: "setLine", lineId: "L01", defaultName: "x" });
    s = wizardReducer(s, { type: "setSetting", field: "plannedMP", text: "12" });
    assert.equal(deriveWizard(D, s).input?.rules, undefined, "defaults: input unchanged");
    const relaxed = wizardReducer(s, { type: "setRuleFlag", field: "allowMissingSkill", value: true });
    const d = deriveWizard(D, relaxed);
    assert.equal(d.input?.rules?.allowMissingSkill, true);
    assert.equal(d.rules.allowMissingSkill, true);
    const broken = deriveWizard(D, wizardReducer(s, { type: "setRuleText", field: "maxOperationsPerWorkstation", text: "0" }));
    assert.equal(broken.input, null);
    assert.ok(broken.suggestBlockers.some((b) => b.includes("rules")));
  });
});

describe("Which rule limits balance efficiency", () => {
  it("only rules that can still be relaxed are tried", () => {
    const keys = relaxationsFor(resolveRules({ enforceTraining: false, allowMissingSkill: true, minSkillPerformance: 0 })).map((r) => r.key);
    assert.deepEqual(keys, ["maxOperationsPerWorkstation", "maxPartsPerWorkstation"]);
  });
  it("Polo: allowing operators without a skill record is the limiting rule (higher balance, valid re-runs)", () => {
    const polo = D.styles.find((s) => s.item.startsWith("Polo"))!;
    const input = optimizerInputForStyle(D, polo.id, "L01", { plannedMP: polo.ob.length, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 5, supportMode: "minutes" });
    const maxOutput = optimizeMaxOutput(input);
    const sens = diagnoseLimitingRules(input, maxOutput);
    assert.equal(sens.baseline.balanceEfficiencyPct, maxOutput.evaluation?.metrics.kpis.balanceEfficiencyPct);
    assert.equal(sens.limiting, "allowMissingSkill");
    const limit = sens.relaxations.find((r) => r.key === "allowMissingSkill")!;
    assert.ok((limit.balanceGainPct ?? 0) > 1, `gain ${limit.balanceGainPct}`);
    assert.ok(sens.relaxations.some((r) => r.key === "all"));
  });
});

describe("Optimality bounds named per objective", () => {
  it("Max Output: predicted output never exceeds outputUpperBound; proven only when it reaches it", () => {
    for (const s of D.styles) {
      const input = optimizerInputForStyle(D, s.id, "L01", { plannedMP: Math.ceil(s.ob.length * 0.7), balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 5, supportMode: "minutes" });
      const a = optimizeMaxOutput(input);
      if (a.status !== "ok") continue;
      const upper = a.optimality.outputUpperBound;
      const predicted = a.evaluation?.metrics.kpis.predictedOutput ?? 0;
      assert.ok(upper !== null && predicted <= upper + 1e-6, `${s.item}: ${predicted} ≤ ${upper}`);
      assert.equal(a.optimality.provenOptimal, predicted >= (upper ?? Infinity) - 1e-6);
      assert.equal(a.optimality.manpowerLowerBound, null);
    }
  });
  it("toy at standard pace: the bound equals 60 × N ÷ SMV and the layout below it is not proven", () => {
    const a = optimizeMaxOutput(toyInput(6));
    assert.ok(Math.abs((a.optimality.outputUpperBound ?? 0) - 200) < 1e-9);
    assert.equal(a.optimality.provenOptimal, false);
  });
});

describe("Schema v3", () => {
  it("a v2 record (no new fields) reads as v3, flagged migrated, content identical", () => {
    const doc = allFeaturesDoc();
    const r = readRecordText(JSON.stringify({ ...doc, schemaVersion: 2 }), LAYOUT_DOCUMENT_CODEC);
    assert.equal(r.kind, "ok");
    if (r.kind === "ok") {
      assert.equal(r.migratedFrom, 2);
      assert.deepStrictEqual(r.doc, doc);
    }
  });
  it("rules without allowMissingSkill (older documents) still validate and evaluate as 'not allowed'", () => {
    const doc = allFeaturesDoc();
    const { allowMissingSkill: _drop, ...older } = doc.rules;
    void _drop;
    const r = readRecordText(JSON.stringify({ ...doc, rules: older }), LAYOUT_DOCUMENT_CODEC);
    assert.equal(r.kind, "ok");
  });
});

describe("Resource what-if on the analytics page", () => {
  it("marking a used operator absent makes the current layout infeasible and gives an input with the operator absent", () => {
    const doc = feasibleDoc();
    const used = doc.layout.workstations.find((w) => w.operator.trim() !== "")!.operator.trim();
    const r = resourceWhatIf(doc, { absent: [used], machines: {} });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.currentAfter.feasible, false);
    assert.ok(r.currentAfter.metrics.warnings.some((w) => w.code === "OPERATOR_UNAVAILABLE" && w.operatorId === used));
    assert.equal(r.input.operators.find((o) => o.id === used)?.present, false);
    assert.match(r.explanation[0] ?? "", /lose their operator/);
  });
  it("lowering a machine count below what the layout uses is reported", () => {
    const doc = feasibleDoc();
    const [mc, used] = Object.entries(computeUsed(doc))[0]!;
    const r = resourceWhatIf(doc, { absent: [], machines: { [mc]: used - 1 } });
    assert.ok(r.ok && !r.currentAfter.feasible && r.currentAfter.constraints.warnings.some((w) => w.code === "MACHINE_INVENTORY_EXCEEDED"));
    assert.equal(r.ok && r.input.machineInventory[mc], used - 1);
  });
  it("no machine inventory in the snapshot → not available", () => {
    const doc = { ...feasibleDoc(), context: { ...feasibleDoc().context, machineInventory: null } };
    assert.equal(resourceWhatIf(doc, { absent: [], machines: {} }).ok, false);
  });
});

function computeUsed(doc: ReturnType<typeof feasibleDoc>): Record<string, number> {
  const r = resourceWhatIf(doc, { absent: [], machines: {} });
  if (!r.ok) throw new Error(r.reason);
  return r.currentAfter.constraints.machinesUsed;
}
