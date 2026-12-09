// Phase 4c — wizard state (W), manual start (M), presentation (P, D10), document creation (D).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { optimizeMaxOutput, optimizeMinManpower } from "../../optimizer/objectives.ts";
import { runOptimizerJob } from "../../optimizer/optimizerJob.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { emptyLayoutFor } from "../../layoutDocumentFactory.ts";
import { buildPrecedenceGraph } from "../../precedence.ts";
import { WarningCollector } from "../../lineBalancingValidation.ts";
import { DEFAULT_SETTINGS, DEFAULT_AVAILABLE_MINUTES } from "../../lineBalancingConstants.ts";
import { deriveWizard, initialWizardState, plannedMpMissing, validateSettings, wizardReducer, canEnterStep, type WizardAction, type WizardState } from "../../wizard/wizardState.ts";
import { describeOverrides } from "../../wizard/resourceOverrides.ts";
import { blankLayout, onePerWorkstationLayout } from "../../wizard/manualStart.ts";
import { buildWizardDocument } from "../../wizard/wizardDocument.ts";
import { groupExplanations, minManpowerTarget, optimalityLabel } from "../../suggestPresentation.ts";
import { formatKpi, formatNumber, formatShare } from "../../kpiFormat.ts";
import { layoutInputSchema } from "../../../../schemas/line-balancing/layoutDocument.schema.ts";
import { checkStorable } from "../../../../services/line-balancing/layoutDocument.service.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import { lineInventory } from "../../../../services/line-balancing/masterData.service.ts";
import { deepFreeze, setup } from "../phase4b/phase4bFixtures.ts";
import type { LayoutAlternative, OptimizerInput } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

const style = D.styles[1]!;
const apply = (s: WizardState, ...actions: WizardAction[]) => actions.reduce(wizardReducer, s);
const ready = () => apply(initialWizardState(),
  { type: "setStyle", styleId: style.id, defaultName: "TS · Line 03" },
  { type: "setLine", lineId: "L03", defaultName: "TS · Line 03" },
  { type: "setSetting", field: "plannedMP", text: String(style.ob.length) },
  { type: "setSetting", field: "targetOutputPerHour", text: "100" },
);

describe("Phase 4c — W wizard state", () => {
  it("W1: steps 2–4 need a style and a line", () => {
    const s0 = initialWizardState();
    assert.equal(canEnterStep(s0, 0), true);
    assert.equal(canEnterStep(s0, 1), false);
    assert.equal(canEnterStep(ready(), 3), true);
  });

  it("Planned MP is required: missing while empty or blank, present once typed (even if invalid, which validation reports)", () => {
    assert.equal(plannedMpMissing(initialWizardState()), true);
    assert.equal(plannedMpMissing(apply(ready(), { type: "setSetting", field: "plannedMP", text: "   " })), true);
    assert.equal(plannedMpMissing(ready()), false);
    const invalid = apply(ready(), { type: "setSetting", field: "plannedMP", text: "2.5" });
    assert.equal(plannedMpMissing(invalid), false);
    assert.ok(deriveWizard(D, invalid).settingsValidation.errors.plannedMP);
  });

  it("D9: planned MP starts empty; other settings start at the approved v3 defaults", () => {
    const s = initialWizardState().settings;
    assert.equal(s.plannedMP, "");
    assert.deepEqual([s.targetEfficiencyPct, s.balanceTolerancePct, s.expectedNptPct, s.targetOutputPerHour], [String(DEFAULT_SETTINGS.targetEfficiencyPct), String(DEFAULT_SETTINGS.balanceTolerancePct), String(DEFAULT_SETTINGS.expectedNptPct), ""]);
  });

  it("W2/D9: invalid values are rejected with a message and kept exactly as typed", () => {
    const cases: [string, string, RegExp][] = [
      ["plannedMP", "2.5", /whole number.*never rounded/],
      ["plannedMP", "0", /whole number/],
      ["plannedMP", "abc", /must be a number/],
      ["plannedMP", "", /Enter the planned manpower/],
      ["targetOutputPerHour", "0", /greater than 0/],
      ["targetEfficiencyPct", "0", /more than 0/],
      ["targetEfficiencyPct", "100.5", /at most 100/],
      ["balanceTolerancePct", "-1", /at least 0/],
      ["expectedNptPct", "100", /between 0 and 10 %/],
      ["expectedNptPct", "10.01", /between 0 and 10 %/],
    ];
    for (const [field, text, pattern] of cases) {
      const s = apply(ready(), { type: "setSetting", field: field as never, text });
      assert.equal(s.settings[field as keyof WizardState["settings"]], text, `${field} kept as typed`);
      const v = validateSettings(s.settings);
      assert.equal(v.settings, null, `${field}=${text}`);
      assert.match(v.errors[field as keyof typeof v.errors] ?? "", pattern);
      const d = deriveWizard(D, s);
      assert.equal(d.input, null, "AI Suggest gets no input");
      assert.ok(d.suggestBlockers.some((b) => /settings/.test(b)));
    }
  });

  it("valid settings become numbers exactly; an empty target is null (D10); support mode is minutes (D11)", () => {
    const v = validateSettings(apply(ready(), { type: "setSetting", field: "targetOutputPerHour", text: "" }, { type: "setSetting", field: "expectedNptPct", text: "4.25" }).settings);
    assert.deepEqual(v.settings, { plannedMP: style.ob.length, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 4.25, supportMode: "minutes" });
  });

  it("W3: without overrides the input equals optimizerInputForStyle", () => {
    const d = deriveWizard(D, ready());
    const settings = validateSettings(ready().settings).settings!;
    assert.deepStrictEqual(d.input, optimizerInputForStyle(D, style.id, "L03", settings));
    assert.deepEqual(d.suggestBlockers, []);
  });

  it("W4: overrides change only attendance and machine counts; master data and input stay untouched", () => {
    const frozenDataset = deepFreeze(structuredClone(D));
    const op = frozenDataset.operators[0]!;
    let s = apply(ready(),
      { type: "setAttendance", operatorId: op.id, present: !op.present, masterPresent: op.present },
      { type: "setMachineCount", mcType: "SNLS", text: "2", masterCount: 13 },
    );
    const d = deriveWizard(frozenDataset, s);
    assert.ok(d.input && d.masterInput);
    assert.equal(d.input!.operators.find((o) => o.id === op.id)!.present, !op.present);
    assert.equal(d.input!.machineInventory.SNLS, 2);
    assert.deepStrictEqual({ ...d.input!, operators: [], machineInventory: {} }, { ...d.masterInput!, operators: [], machineInventory: {} });
    assert.equal(d.masterInput!.operators.find((o) => o.id === op.id)!.present, op.present, "master input unchanged");
    assert.equal(describeOverrides(d.masterInput!, s.overrides).length, 2);
    // Toggling back to the master value removes the override.
    s = apply(s, { type: "setAttendance", operatorId: op.id, present: op.present, masterPresent: op.present });
    assert.deepEqual(s.overrides.attendance, {});
  });

  it("an invalid machine count is kept as typed and blocks AI Suggest; a new line discards machine overrides", () => {
    const s = apply(ready(), { type: "setMachineCount", mcType: "OVL", text: "1.5", masterCount: 8 });
    assert.equal(s.machineText.OVL, "1.5");
    const d = deriveWizard(D, s);
    assert.match(d.machineErrors.OVL ?? "", /whole number/);
    assert.equal(d.input, null);
    const moved = apply(s, { type: "setLine", lineId: "L04", defaultName: "x" });
    assert.deepEqual(moved.machineText, {});
  });

  it("W5: the input key changes with every input and is stable otherwise", () => {
    const a = deriveWizard(D, ready()).inputKey;
    assert.equal(deriveWizard(D, ready()).inputKey, a);
    for (const action of [
      { type: "setSetting", field: "expectedNptPct", text: "1" },
      { type: "setSetting", field: "targetOutputPerHour", text: "101" },
      { type: "setLine", lineId: "L04", defaultName: "" },
      { type: "setMachineCount", mcType: "FL", text: "9", masterCount: 3 },
      { type: "setAttendance", operatorId: D.operators[1]!.id, present: !D.operators[1]!.present, masterPresent: D.operators[1]!.present },
    ] as WizardAction[]) {
      assert.notEqual(deriveWizard(D, apply(ready(), action)).inputKey, a, action.type);
    }
    // The name is not an optimizer input.
    assert.equal(deriveWizard(D, apply(ready(), { type: "setName", name: "Other" })).inputKey, a);
  });

  it("the default name follows style and line until the user types one", () => {
    let s = apply(initialWizardState(), { type: "setStyle", styleId: style.id, defaultName: "A" });
    assert.equal(s.name, "A");
    s = apply(s, { type: "setName", name: "Mine" }, { type: "setLine", lineId: "L01", defaultName: "B" });
    assert.equal(s.name, "Mine");
  });

  it("W6: precedence errors from the engine block AI Suggest", () => {
    const cyclic = structuredClone(D);
    const st = cyclic.styles[1]!;
    st.ob[0]!.dep = String(st.ob[st.ob.length - 1]!.seq);
    st.ob[st.ob.length - 1]!.dep = String(st.ob[0]!.seq);
    const d = deriveWizard(cyclic, ready());
    assert.ok(d.precedence && d.precedence.errors.length > 0);
    assert.ok(d.suggestBlockers.some((b) => /precedence errors/.test(b)));
    // The simulated styles themselves have no precedence error.
    for (const s of D.styles) {
      const c = new WarningCollector();
      buildPrecedenceGraph(s.ob, c);
      assert.equal(c.items.filter((w) => w.severity === "error").length, 0, s.item);
    }
  });
});

describe("Phase 4c — M manual start", () => {
  const input = deriveWizard(D, ready()).input as OptimizerInput;
  const rules = resolveRules(undefined);

  it("M1: blank equals emptyLayoutFor", () => {
    assert.deepStrictEqual(blankLayout(input), emptyLayoutFor(input));
  });

  it("M2: one op per WS in flow order, machine = op type, Av default, operators empty, schema-valid", () => {
    const layout = onePerWorkstationLayout(input, rules)!;
    const order = buildPrecedenceGraph(input.ob, new WarningCollector(), { assemblyPartNames: new Set(rules.assemblyPartNames) }).topologicalOrder!;
    assert.deepEqual(layout.workstations.map((w) => w.assignOps.map((r) => r.seq)), order.map((s) => [s]));
    for (const ws of layout.workstations) {
      assert.equal(ws.mcType, input.ob.find((o) => o.seq === ws.assignOps[0]!.seq)!.mcType);
      assert.equal(ws.avMin, DEFAULT_AVAILABLE_MINUTES);
      assert.equal(ws.operator, "");
    }
    assert.equal(layoutInputSchema.safeParse(layout).success, true);
    assert.doesNotThrow(() => evaluateLayout(layout));
  });

  it("M3: a cyclic OB gives no flow order, so no layout", () => {
    const cyclic = structuredClone(input);
    cyclic.ob[0]!.dep = String(cyclic.ob[1]!.seq);
    cyclic.ob[1]!.dep = String(cyclic.ob[0]!.seq);
    assert.equal(onePerWorkstationLayout(cyclic, rules), null);
  });
});

describe("Phase 4c — P presentation and D10 derived target", () => {
  it("P1: optimality labels come only from objective × provenOptimal × status", () => {
    const alt = (objective: LayoutAlternative["objective"], provenOptimal: boolean, status: "ok" | "infeasible" = "ok") =>
      ({ objective, status, optimality: { method: "", provenOptimal, outputUpperBound: null, manpowerLowerBound: 1, note: "" } });
    assert.deepEqual(optimalityLabel(alt("maxOutput", true)), { text: "Proven optimal predicted output", tone: "proven" });
    assert.deepEqual(optimalityLabel(alt("maxOutput", false)), { text: "Estimated, not proven optimal", tone: "heuristic" });
    assert.deepEqual(optimalityLabel(alt("minManpower", true)), { text: "Proven minimum", tone: "proven" });
    assert.deepEqual(optimalityLabel(alt("minManpower", false)), { text: "Estimated, not proven minimal", tone: "heuristic" });
    assert.deepEqual(optimalityLabel(alt("bestSkillFit", false)), { text: "Exact assignment on an estimated plan", tone: "exact" });
    assert.deepEqual(optimalityLabel(alt("maxOutput", true, "infeasible")), { text: "No feasible result", tone: "none" });
  });

  it("D10: empty target → Min Manpower targets Max Output's predicted output, shown as derived", () => {
    const s = apply(ready(), { type: "setSetting", field: "targetOutputPerHour", text: "" });
    const input = deriveWizard(D, s).input!;
    const job = runOptimizerJob(input);
    const maxOutput = optimizeMaxOutput(input);
    assert.deepStrictEqual(job.alternatives[1], optimizeMinManpower(input, maxOutput));
    const target = minManpowerTarget(input, job.alternatives);
    const predicted = job.alternatives[0]!.evaluation!.metrics.kpis.predictedOutput!;
    assert.deepEqual(target, { kind: "derived", value: predicted });
    // The engine really worked to that value: its note states it.
    assert.ok(job.alternatives[1]!.optimality.note.includes(`target ${predicted.toFixed(2)}`) || job.alternatives[1]!.status === "infeasible");
  });

  it("D10: a typed target is reported as entered", () => {
    const input = deriveWizard(D, ready()).input!;
    assert.deepEqual(minManpowerTarget(input, runOptimizerJob(input).alternatives), { kind: "entered", value: 100 });
  });

  it("D10: no target and an infeasible Max Output → no derived target", () => {
    const input = deriveWizard(D, ready()).input!;
    const noTarget = { ...input, settings: { ...input.settings, targetOutputPerHour: null } };
    const alts = runOptimizerJob(noTarget).alternatives.map((a, i) => (i === 0 ? { ...a, status: "infeasible" as const, evaluation: null } : a));
    assert.deepEqual(minManpowerTarget(noTarget, alts), { kind: "none" });
  });

  it("P2: explanation grouping keeps each explanation exactly once, in order", () => {
    const alt = runOptimizerJob(deriveWizard(D, ready()).input!).alternatives[0]!;
    const groups = groupExplanations(alt.explanations);
    const flat = groups.flatMap((g) => g.items);
    assert.equal(flat.length, alt.explanations.length);
    for (const g of groups) {
      const original = alt.explanations.filter((e) => e.scope === g.scope);
      assert.deepEqual(g.items, original);
    }
  });

  it("P3: display formatting never changes values; null shows a dash", () => {
    assert.equal(formatNumber(null, 2), "—");
    assert.equal(formatNumber(Number.NaN, 2), "—");
    assert.equal(formatNumber(1234.5678, 2), "1,234.57");
    assert.equal(formatKpi("predictedOutput", 175.75), "175.8 pcs/hr");
    assert.equal(formatKpi("balanceEfficiencyPct", 93.333), "93.3 %");
    assert.equal(formatShare(0.5), "50 %");
    const v = 0.123456789;
    formatNumber(v, 2);
    assert.equal(v, 0.123456789);
  });
});

describe("Phase 4c — D document creation", () => {
  const at = "2026-11-28T12:00:00.000Z";
  const ids = { layoutId: "wiz-layout", versionId: "wiz-v1" };

  it("D1/D5: an alternative becomes a storable draft v1 whose evaluation equals the worker's", () => {
    const state = ready();
    const derived = deriveWizard(D, state);
    const job = runOptimizerJob(derived.input!);
    for (const alt of job.alternatives.filter((a) => a.status === "ok")) {
      const r = buildWizardDocument({ dataset: D, state, derived, source: { kind: "alternative", alternative: alt }, ids, at });
      assert.ok(r.ok, r.ok ? "" : r.reason);
      if (!r.ok) continue;
      assert.equal(checkStorable(r.doc).ok, true);
      assert.equal(r.doc.origin.kind, alt.objective);
      assert.equal(r.doc.versionNo, 1);
      assert.equal(r.doc.status, "draft");
      assert.equal(r.doc.name, state.name);
      assert.deepStrictEqual(evaluateDocument(r.doc), alt.evaluation);
      const { core, repo } = setup();
      assert.equal(core.create(r.doc).ok, true);
      const loaded = repo.get(ids.versionId);
      assert.ok(loaded.ok);
      if (loaded.ok) assert.deepStrictEqual(loaded.value.doc, r.doc);
    }
  });

  it("D2/D3: the snapshot holds the overrides; the 'created' entry lists them", () => {
    const op = D.operators.find((o) => o.present)!;
    const state = apply(ready(),
      { type: "setAttendance", operatorId: op.id, present: false, masterPresent: true },
      { type: "setMachineCount", mcType: "OVL", text: "20", masterCount: lineInventory(D, "L03").OVL ?? 0 },
    );
    const derived = deriveWizard(D, state);
    const r = buildWizardDocument({ dataset: D, state, derived, source: { kind: "manual", manualKind: "blank" }, ids, at });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.doc.context.operators.find((o) => o.id === op.id)?.present, false);
    assert.equal(r.doc.context.machineInventory?.OVL, 20);
    const created = r.doc.changeLog[0]!;
    assert.equal(created.kind, "created");
    assert.match(created.message, /master data unchanged/);
    assert.match(created.message, new RegExp(`${op.id}\\) marked absent`));
    assert.match(created.message, new RegExp(`OVL machines set to 20 \\(master data: ${lineInventory(D, "L03").OVL}\\)`));
    assert.equal(r.doc.origin.kind, "manual");
  });

  it("without overrides the created entry is unchanged from Phase 4b", () => {
    const derived = deriveWizard(D, ready());
    const r = buildWizardDocument({ dataset: D, state: ready(), derived, source: { kind: "manual", manualKind: "onePerWorkstation" }, ids, at });
    assert.ok(r.ok);
    if (r.ok) assert.equal(r.doc.changeLog[0]!.message, "Created (manual layout).");
  });

  it("refuses: blank name, invalid inputs, infeasible alternative", () => {
    const blank = apply(ready(), { type: "setName", name: "  " });
    const r1 = buildWizardDocument({ dataset: D, state: blank, derived: deriveWizard(D, blank), source: { kind: "manual", manualKind: "blank" }, ids, at });
    assert.ok(!r1.ok && /name/.test(r1.reason));
    const bad = apply(ready(), { type: "setSetting", field: "plannedMP", text: "2.5" });
    const r2 = buildWizardDocument({ dataset: D, state: bad, derived: deriveWizard(D, bad), source: { kind: "manual", manualKind: "blank" }, ids, at });
    assert.ok(!r2.ok);
    const derived = deriveWizard(D, ready());
    const infeasible = { ...runOptimizerJob(derived.input!).alternatives[0]!, status: "infeasible" as const, reason: "No feasible layout found.", layout: null };
    const r3 = buildWizardDocument({ dataset: D, state: ready(), derived, source: { kind: "alternative", alternative: infeasible }, ids, at });
    assert.ok(!r3.ok && /No feasible layout/.test(r3.reason));
  });

  it("D4: a storage error is reported and nothing is written", () => {
    const derived = deriveWizard(D, ready());
    const r = buildWizardDocument({ dataset: D, state: ready(), derived, source: { kind: "manual", manualKind: "blank" }, ids, at });
    assert.ok(r.ok);
    if (!r.ok) return;
    const { core, store } = setup({}, { quotaChars: 1000 });
    const saved = core.create(r.doc);
    assert.equal(saved.ok, false);
    if (!saved.ok) assert.equal(saved.error.code, "QUOTA_EXCEEDED");
    assert.deepEqual(store.snapshot(), {});
  });
});

describe("Phase 4c — comparison highlighting", () => {
  it("uses the row's own direction; ties and undirected rows highlight nothing; nulls are skipped", async () => {
    const { betterObjectives } = await import("../../suggestPresentation.ts");
    const objs = ["maxOutput", "minManpower", "bestSkillFit"];
    assert.deepEqual(betterObjectives({ better: "higher", values: { maxOutput: 10, minManpower: 8, bestSkillFit: 10 } }, objs), ["maxOutput", "bestSkillFit"]);
    assert.deepEqual(betterObjectives({ better: "lower", values: { maxOutput: 10, minManpower: 8, bestSkillFit: null } }, objs), ["minManpower"]);
    assert.deepEqual(betterObjectives({ better: "none", values: { maxOutput: 1, minManpower: 2 } }, objs), []);
    assert.deepEqual(betterObjectives({ better: "higher", values: { maxOutput: 5, minManpower: 5, bestSkillFit: 5 } }, objs), []);
    assert.deepEqual(betterObjectives({ better: "higher", values: { maxOutput: 5, minManpower: null, bestSkillFit: null } }, objs), []);
  });
});
