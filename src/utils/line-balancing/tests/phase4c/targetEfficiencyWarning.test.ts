// Target efficiency plausibility warning: non-blocking, UI only.
// Below 40 % (but valid) → "Target efficiency is unusually low. Did you mean 40%?".
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { checkSettingField, settingFieldWarning, TARGET_EFFICIENCY_LOW_WARNING } from "../../fieldParsing.ts";
import { TARGET_EFFICIENCY_PLAUSIBLE_MIN_PCT } from "../../lineBalancingConstants.ts";
import { minimumManpower, plannedOutput } from "../../lineBalancingCalculations.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { approvalBlockers } from "../../layoutReadiness.ts";
import { deriveWizard, initialWizardState, validateSettings, wizardReducer, type WizardAction, type WizardState } from "../../wizard/wizardState.ts";
import { baseLayout } from "../lineBalancingFixtures.ts";
import { feasibleDoc } from "../phase4b/phase4bFixtures.ts";

const style = D.styles[1]!;
const apply = (s: WizardState, ...actions: WizardAction[]) => actions.reduce(wizardReducer, s);
const ready = (eff: string) => apply(initialWizardState(),
  { type: "setStyle", styleId: style.id, defaultName: "TS · Line 03" },
  { type: "setLine", lineId: "L03", defaultName: "TS · Line 03" },
  { type: "setSetting", field: "plannedMP", text: String(style.ob.length) },
  { type: "setSetting", field: "targetOutputPerHour", text: "100" },
  { type: "setSetting", field: "targetEfficiencyPct", text: eff },
);

describe("Target efficiency — plausibility warning", () => {
  it("one threshold (40 %) and one message, shared by the wizard and the Settings drawer", () => {
    assert.equal(TARGET_EFFICIENCY_PLAUSIBLE_MIN_PCT, 40);
    assert.equal(TARGET_EFFICIENCY_LOW_WARNING, "Target efficiency is unusually low. Did you mean 40%?");
  });

  it("below 40 % (valid) → warning", () => {
    for (const t of ["4", "0.5", "25", "39", "39.99", " 4 "]) assert.equal(settingFieldWarning("targetEfficiencyPct", t), TARGET_EFFICIENCY_LOW_WARNING, t);
  });

  it("exactly 40 % → no warning", () => {
    assert.equal(settingFieldWarning("targetEfficiencyPct", "40"), null);
    assert.equal(settingFieldWarning("targetEfficiencyPct", "40.0"), null);
  });

  it("above 40 % → no warning (up to the 100 % limit)", () => {
    for (const t of ["40.01", "60", "85", "100"]) assert.equal(settingFieldWarning("targetEfficiencyPct", t), null, t);
  });

  it("invalid values show only the existing validation error, never the warning; the range is unchanged", () => {
    for (const t of ["", "0", "-4", "101", "abc", "NaN", "Infinity"]) {
      assert.equal(settingFieldWarning("targetEfficiencyPct", t), null, t);
      assert.deepEqual(checkSettingField("targetEfficiencyPct", t), { ok: false, error: "Target efficiency must be more than 0 and at most 100 %." }, t);
    }
    assert.deepEqual(checkSettingField("targetEfficiencyPct", "4"), { ok: true, value: 4 }, "4 % is still a valid value");
  });

  it("other settings never get this warning", () => {
    for (const f of ["plannedMP", "targetOutputPerHour", "balanceTolerancePct", "expectedNptPct"] as const) {
      assert.equal(settingFieldWarning(f, "4"), null, f);
    }
  });
});

describe("Target efficiency — the warning is non-blocking and changes no result", () => {
  it("the wizard accepts 4 %: no setting error, no AI Suggest blocker, an optimizer input is built", () => {
    const low = deriveWizard(D, ready("4"));
    const normal = deriveWizard(D, ready("85"));
    assert.deepEqual(validateSettings(ready("4").settings).errors, {});
    assert.equal(low.settingsValidation.settings?.targetEfficiencyPct, 4);
    assert.deepEqual(low.suggestBlockers, normal.suggestBlockers);
    assert.deepEqual(low.suggestBlockers, []);
    assert.ok(low.input, "AI Suggest can run");
  });

  it("Minimum MP and Planned Output keep their formulas (4 % → 238 for SMV 5.70 at 100 pcs/hr)", () => {
    assert.equal(minimumManpower(5.7, 100, 4), 238);
    assert.equal(plannedOutput(100, 4), 4);
  });

  it("the engine adds no warning or error for a low efficiency; feasibility and approval are unchanged", () => {
    const at = (eff: number) => evaluateLayout(baseLayout({ settings: { ...baseLayout().settings, targetEfficiencyPct: eff } }));
    const low = at(4);
    const normal = at(85);
    assert.equal(low.feasible, normal.feasible);
    assert.deepEqual(low.metrics.warnings.map((w) => w.code), normal.metrics.warnings.map((w) => w.code));
    assert.ok(!JSON.stringify(low).includes("unusually low"));

    const doc = feasibleDoc();
    const lowDoc = { ...doc, layout: { ...doc.layout, settings: { ...doc.layout.settings, targetEfficiencyPct: 4 } } };
    const e = evaluateDocument(lowDoc);
    assert.equal(e.feasible, true);
    assert.deepEqual(approvalBlockers(lowDoc, e), approvalBlockers(doc, evaluateDocument(doc)), "approval is not blocked by it");
  });
});
