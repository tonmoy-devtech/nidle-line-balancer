// Manpower policy — controlled flexibility around Planned MP (default ± 5 %).
// Planned MP is the reference; Layout MP (people) must lie in
// ⌈P × (1 − t)⌉ … ⌊P × (1 + t)⌋. Nothing is ever padded or trimmed to fit.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { describeManpowerRange, manpowerPolicyWarnings, manpowerRange, manpowerStatus } from "../../manpowerPolicy.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { approvalBlockers } from "../../layoutReadiness.ts";
import { DEFAULT_PROVISIONAL_RULES, resolveRules } from "../../optimizer/provisionalRules.ts";
import { optimizeBestSkillFit, optimizeMaxOutput, optimizeMinManpower } from "../../optimizer/objectives.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { checkRuleField, defaultRuleText, emptyRuleOverrides, resolveRuleOverrides, setRuleFlag, setRuleText } from "../../wizard/ruleOverrides.ts";
import { deriveWizard, initialWizardState, wizardReducer, type WizardAction, type WizardState } from "../../wizard/wizardState.ts";
import { PROVISIONAL_RULE_CATALOG } from "../../../app/provisionalRuleCatalog.ts";
import { layoutDocumentSchema } from "../../../../schemas/line-balancing/layoutDocument.schema.ts";
import { feasibleDoc, styleCases } from "../phase4b/phase4bFixtures.ts";
import { op, ref, ws } from "../lineBalancingFixtures.ts";
import type { LayoutInput, LayoutSettings } from "../../../../types/pre-production/lineBalancing.types.ts";

const POLICY = { manpowerTolerance: 0.05 };

/** n helper operations, one workstation (one person) each, Planned MP `plannedMP`. */
function peopleLayout(n: number, plannedMP: number): LayoutInput {
  return {
    ob: Array.from({ length: n }, (_, i) => op(i + 1, `Op ${i + 1}`, "HELPER", 0.5)),
    workstations: Array.from({ length: n }, (_, i) => ws(i + 1, { assign: [ref(i + 1)], mcType: "HELPER" })),
    mergeConfigs: [],
    settings: { plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 0, supportMode: "minutes" },
  };
}
const policyCodes = (l: LayoutInput, tolerance: number | null = 0.05) =>
  evaluateLayout(l, { manpowerTolerance: tolerance }).constraints.warnings.filter((w) => w.code.startsWith("MANPOWER_")).map((w) => w.code);

describe("Manpower policy — the allowed range (one central rule)", () => {
  it("the default tolerance is 5 %, defined once in the provisional rules", () => {
    assert.equal(DEFAULT_PROVISIONAL_RULES.manpowerTolerance, 0.05);
    assert.equal(resolveRules(undefined).manpowerTolerance, 0.05);
    assert.ok(PROVISIONAL_RULE_CATALOG.some((r) => r.key === "manpowerTolerance"));
  });

  it("Planned MP 20 ± 5 % → 19–21; Planned MP 5 ± 5 % → 5–5 (the business examples)", () => {
    assert.deepEqual(manpowerRange(20, 0.05), { plannedMP: 20, tolerance: 0.05, min: 19, max: 21 });
    assert.deepEqual(manpowerRange(5, 0.05), { plannedMP: 5, tolerance: 0.05, min: 5, max: 5 });
  });

  it("small Planned MP values where rounding matters: no flexibility below 20", () => {
    for (const [p, min, max] of [[1, 1, 1], [2, 2, 2], [10, 10, 10], [19, 19, 19], [21, 20, 22], [30, 29, 31]] as const) {
      const r = manpowerRange(p, 0.05);
      assert.deepEqual([r?.min, r?.max], [min, max], `Planned MP ${p}`);
    }
  });

  it("exact edges survive floating-point error (20 × 0.95, 40 × 1.05, 60, 100, 140, 200)", () => {
    for (const [p, min, max] of [[20, 19, 21], [40, 38, 42], [60, 57, 63], [100, 95, 105], [140, 133, 147], [200, 190, 210]] as const) {
      const r = manpowerRange(p, 0.05);
      assert.deepEqual([r?.min, r?.max], [min, max], `Planned MP ${p}`);
    }
  });

  it("tolerance 0 means exactly Planned MP; a wider tolerance widens conservatively", () => {
    assert.deepEqual([manpowerRange(20, 0)?.min, manpowerRange(20, 0)?.max], [20, 20]);
    assert.deepEqual([manpowerRange(20, 0.1)?.min, manpowerRange(20, 0.1)?.max], [18, 22]);
  });

  it("no range for an invalid Planned MP or tolerance (nothing is guessed)", () => {
    for (const p of [0, -3, 20.5, Number.NaN, null, undefined]) assert.equal(manpowerRange(p, 0.05), null, String(p));
    for (const t of [-0.01, 1, Number.NaN, null, undefined]) assert.equal(manpowerRange(20, t), null, String(t));
  });

  it("status and wording", () => {
    const r = manpowerRange(20, 0.05)!;
    assert.deepEqual([18, 19, 20, 21, 22].map((n) => manpowerStatus(n, r)), ["below", "within", "within", "within", "above"]);
    assert.equal(describeManpowerRange(r), "19–21 people (Planned MP 20 ± 5 %)");
    assert.equal(describeManpowerRange(manpowerRange(5, 0.05)!), "5 people (Planned MP 5 ± 5 %)");
    assert.deepEqual(manpowerPolicyWarnings(0, r), [], "an empty layout has no manpower to check");
    assert.deepEqual(manpowerPolicyWarnings(18, null), [], "no range → not checked");
  });
});

describe("Manpower policy — manual layout validation (Planned MP 20 ± 5 % → 19–21)", () => {
  it("below the minimum (18 people) is an error and the layout is infeasible", () => {
    const e = evaluateLayout(peopleLayout(18, 20), POLICY);
    assert.deepEqual(policyCodes(peopleLayout(18, 20)), ["MANPOWER_BELOW_POLICY"]);
    assert.equal(e.feasible, false);
    const w = e.constraints.warnings.find((x) => x.code === "MANPOWER_BELOW_POLICY");
    assert.equal(w?.severity, "error");
    assert.equal(w?.message, "The layout needs 18 people, below the manpower policy: allowed 19–21 people (Planned MP 20 ± 5 %).");
  });

  it("exactly the minimum (19), equal to Planned MP (20) and exactly the maximum (21) are valid", () => {
    for (const n of [19, 20, 21]) {
      assert.deepEqual(policyCodes(peopleLayout(n, 20)), [], `${n} people`);
      assert.equal(evaluateLayout(peopleLayout(n, 20), POLICY).feasible, true, `${n} people`);
    }
  });

  it("above the maximum (22 people) is an error", () => {
    assert.deepEqual(policyCodes(peopleLayout(22, 20)), ["MANPOWER_ABOVE_POLICY"]);
    assert.match(evaluateLayout(peopleLayout(22, 20), POLICY).constraints.warnings.find((w) => w.code === "MANPOWER_ABOVE_POLICY")?.message ?? "",
      /needs 22 people, above the manpower policy: allowed 19–21 people/);
  });

  it("small Planned MP (5 ± 5 % → exactly 5): 4 and 6 people are errors, 5 is valid", () => {
    assert.deepEqual(policyCodes(peopleLayout(4, 5)), ["MANPOWER_BELOW_POLICY"]);
    assert.deepEqual(policyCodes(peopleLayout(5, 5)), []);
    assert.deepEqual(policyCodes(peopleLayout(6, 5)), ["MANPOWER_ABOVE_POLICY"]);
  });

  it("people, not positions: a half-time standalone WS still needs one person", () => {
    const l = peopleLayout(21, 20);
    l.workstations[0] = ws(1, { assign: [ref(1)], mcType: "HELPER", avMin: 30 });
    const k = evaluateLayout(l, POLICY).metrics.kpis;
    assert.equal(k.layoutMP, 20.5);
    assert.equal(k.layoutPeople, 21);
    assert.deepEqual(policyCodes(l), [], "21 people is within 19–21");
    const over = peopleLayout(22, 20);
    over.workstations[0] = ws(1, { assign: [ref(1)], mcType: "HELPER", avMin: 30 });
    assert.equal(evaluateLayout(over, POLICY).metrics.kpis.layoutMP, 21.5);
    assert.deepEqual(policyCodes(over), ["MANPOWER_ABOVE_POLICY"], "22 people even though 21.5 positions");
  });

  it("a merged group (two half-time WS, one operator) counts as one person", () => {
    const l = peopleLayout(20, 20);
    l.workstations[18] = ws(19, { assign: [ref(19)], mcType: "HELPER", avMin: 30, operator: "M" });
    l.workstations[19] = ws(20, { assign: [ref(20)], mcType: "HELPER", avMin: 30, operator: "M" });
    l.mergeConfigs = [{ id: null, wsIds: [19, 20] }];
    assert.equal(evaluateLayout(l, POLICY).metrics.kpis.layoutPeople, 19);
    assert.deepEqual(policyCodes(l), []);
  });

  it("support minutes do not change the headcount", () => {
    const l = peopleLayout(19, 20);
    l.workstations[0] = ws(1, { assign: [ref(1)], support: [ref(2, { supportMin: 5 })], supMin: 5, mcType: "HELPER" });
    assert.equal(evaluateLayout(l, POLICY).metrics.kpis.layoutPeople, 19);
    assert.deepEqual(policyCodes(l), []);
  });

  it("unstaffed positions still count (the headcount the layout needs)", () => {
    const l = peopleLayout(22, 20);
    l.workstations[21] = ws(22, { assign: [ref(22)], mcType: "HELPER", operator: "" });
    assert.deepEqual(policyCodes(l), ["MANPOWER_ABOVE_POLICY"]);
  });

  it("an empty layout and an invalid Planned MP are not checked; no tolerance in the context = not checked", () => {
    assert.deepEqual(policyCodes({ ...peopleLayout(3, 20), workstations: [] }), []);
    assert.deepEqual(policyCodes(peopleLayout(18, 0)), []);
    assert.deepEqual(policyCodes(peopleLayout(18, 20), null), []);
  });

  it("the existing Planned MP warnings are unchanged (reference comparisons, not the policy)", () => {
    const w = evaluateLayout(peopleLayout(21, 20), POLICY).metrics.warnings.map((x) => x.code);
    assert.ok(w.includes("LAYOUT_MP_EXCEEDS_PLANNED"));
    assert.ok(evaluateLayout(peopleLayout(19, 20), POLICY).metrics.warnings.some((x) => x.code === "UNUSED_PLANNED_MP"));
  });
});

describe("Manpower policy — stored documents (board) and approval", () => {
  it("a document's stored rules carry the tolerance; out of range blocks approval", () => {
    const doc = feasibleDoc();
    assert.equal(doc.rules.manpowerTolerance, 0.05);
    const people = evaluateDocument(doc).metrics.kpis.layoutPeople;
    assert.ok(evaluateDocument(doc).feasible);
    // Planned MP far above the headcount → below the policy minimum.
    const low = { ...doc, layout: { ...doc.layout, settings: { ...doc.layout.settings, plannedMP: people + 10 } } };
    const e = evaluateDocument(low);
    assert.equal(e.feasible, false);
    assert.ok(e.constraints.warnings.some((w) => w.code === "MANPOWER_BELOW_POLICY" && w.severity === "error"));
    assert.ok(approvalBlockers(low, e).length > 0, "approval is blocked");
  });

  it("a layout stored before the rule (no tolerance) keeps its old evaluation and stays valid to the schema", () => {
    const doc = feasibleDoc();
    const people = evaluateDocument(doc).metrics.kpis.layoutPeople;
    const { manpowerTolerance: _dropped, ...oldRules } = doc.rules;
    const legacy = { ...doc, rules: oldRules, layout: { ...doc.layout, settings: { ...doc.layout.settings, plannedMP: people + 10 } } };
    assert.equal(layoutDocumentSchema.safeParse(legacy).success, true);
    const e = evaluateDocument(legacy);
    assert.ok(!e.constraints.warnings.some((w) => w.code.startsWith("MANPOWER_")));
    assert.equal(e.feasible, true);
  });
});

describe("Manpower policy — the wizard's Manpower allowance (± %, beside Planned MP)", () => {
  const style = D.styles[2]!;
  const apply = (s: WizardState, ...actions: WizardAction[]) => actions.reduce(wizardReducer, s);
  const wizard = (plannedMP: string, ...more: WizardAction[]) => apply(initialWizardState(),
    { type: "setStyle", styleId: style.id, defaultName: "x" },
    { type: "setLine", lineId: "L01", defaultName: "x" },
    { type: "setSetting", field: "plannedMP", text: plannedMP },
    ...more);
  const allowance = (text: string): WizardAction => ({ type: "setRuleText", field: "manpowerTolerance", text });

  it("is typed in percent and shows 5 by default (stored as the 0.05 rule)", () => {
    assert.equal(defaultRuleText("manpowerTolerance"), "5");
    assert.deepEqual(checkRuleField("manpowerTolerance", "5"), { ok: true, value: 0.05 });
    assert.deepEqual(checkRuleField("manpowerTolerance", "10"), { ok: true, value: 0.1 });
    assert.deepEqual(checkRuleField("manpowerTolerance", "0"), { ok: true, value: 0 });
    assert.deepEqual(checkRuleField("manpowerTolerance", "50"), { ok: true, value: 0.5 });
    assert.deepEqual(checkRuleField("manpowerTolerance", "7.5"), { ok: true, value: 0.075 });
  });

  it("rejects anything outside 0–50 %", () => {
    for (const t of ["-1", "50.1", "", "abc"]) {
      const r = checkRuleField("manpowerTolerance", t);
      assert.equal(r.ok, false, t);
      if (!r.ok) assert.match(r.error, /Manpower allowance is a percentage from 0 to 50/);
    }
  });

  it("default: Planned MP 25 ± 5 % → 24–26, and no rule counts as changed", () => {
    const d = deriveWizard(D, wizard("25"));
    assert.equal(d.rulesValidation.rules.manpowerTolerance, 0.05);
    assert.equal(d.rulesValidation.changed, false);
    assert.equal(describeManpowerRange(manpowerRange(25, d.rulesValidation.rules.manpowerTolerance)!), "24–26 people (Planned MP 25 ± 5 %)");
  });

  it("dynamic: typing 10 makes it Planned MP 25 ± 10 % → 23–27, and the run uses it", () => {
    const d = deriveWizard(D, wizard("25", allowance("10")));
    assert.equal(d.rulesValidation.rules.manpowerTolerance, 0.1);
    assert.equal(describeManpowerRange(manpowerRange(25, d.rulesValidation.rules.manpowerTolerance)!), "23–27 people (Planned MP 25 ± 10 %)");
    assert.equal(d.input?.rules?.manpowerTolerance, 0.1, "AI Suggest and the new layout get ± 10 %");
    assert.deepEqual(d.suggestBlockers, []);
  });

  it("typing 5 back removes the override (it is the default)", () => {
    assert.deepEqual(wizard("25", allowance("10"), allowance("5")).ruleOverrides.text, {});
  });

  it("an invalid allowance blocks AI Suggest with a message pointing beside Planned MP", () => {
    const d = deriveWizard(D, wizard("25", allowance("60")));
    assert.ok(d.rulesValidation.errors.manpowerTolerance);
    assert.ok(d.suggestBlockers.includes("Correct the manpower allowance in step 3 (beside Planned MP)."));
    assert.ok(!d.suggestBlockers.includes("Correct the rules in step 3 (Rules used)."));
  });

  it("\"Defaults\" in Advanced: rules used resets the other rules but keeps the allowance", () => {
    const s = wizard("25", allowance("10"), { type: "setRuleText", field: "maxPartsPerWorkstation", text: "3" });
    const withFlag = { ...s, ruleOverrides: setRuleFlag(s.ruleOverrides, "enforceTraining", false) };
    const reset = wizardReducer(withFlag, { type: "resetRules" });
    assert.deepEqual(reset.ruleOverrides, { text: { manpowerTolerance: "10" }, flags: {} });
    assert.deepEqual(wizardReducer(wizard("25"), { type: "resetRules" }).ruleOverrides, emptyRuleOverrides());
  });

  it("a typed allowance reaches the run's rules through resolveRuleOverrides (Planned MP 20, 10 → 18–22)", () => {
    const v = resolveRuleOverrides(setRuleText(emptyRuleOverrides(), "manpowerTolerance", "10"));
    assert.equal(v.rules.manpowerTolerance, 0.1);
    assert.equal(v.changed, true);
    assert.deepEqual([manpowerRange(20, v.rules.manpowerTolerance)?.min, manpowerRange(20, v.rules.manpowerTolerance)?.max], [18, 22]);
  });
});

// ── AI Suggest objectives ───────────────────────────────────────────────────

const settings = (plannedMP: number, target: number | null): LayoutSettings =>
  ({ plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 0, supportMode: "minutes" });
const hoodie = (plannedMP: number, target: number | null) => optimizerInputForStyle(D, "STY-HOOD-03", "L01", settings(plannedMP, target));
const people = (a: { evaluation: { metrics: { kpis: { layoutPeople: number } } } | null }) => a.evaluation?.metrics.kpis.layoutPeople ?? -1;

describe("Manpower policy — Maximum Output", () => {
  it("may use up to the policy maximum (Planned MP 20 → at most 21), never more, never below 19", () => {
    const a = optimizeMaxOutput(hoodie(20, null));
    assert.equal(a.status, "ok", a.reason ?? "");
    assert.ok(people(a) >= 19 && people(a) <= 21, `${people(a)} people`);
    assert.match(a.optimality.note, /with 21 operators/, "searched with the policy maximum");
    assert.match(a.optimality.note, /Manpower policy: 19–21 people \(Planned MP 20 ± 5 %\); this layout needs \d+\./);
  });

  it("fewer present operators than the policy minimum → reported infeasible, not silently capped", () => {
    const input = hoodie(20, null);
    let keep = 10;
    const few = { ...input, operators: input.operators.map((o) => ({ ...o, present: o.present && keep-- > 0 })) };
    const a = optimizeMaxOutput(few);
    assert.equal(a.status, "infeasible");
    assert.equal(a.layout, null);
    assert.match(a.reason ?? "", /Infeasible under the current manpower policy: only 10 operators are present, but the policy needs at least 19/);
  });
});

describe("Manpower policy — Minimum Manpower", () => {
  it("never goes below the policy minimum, even when the target needs fewer (Planned MP 20, target 100 → 19)", () => {
    const a = optimizeMinManpower(hoodie(20, 100));
    assert.equal(a.status, "ok", a.reason ?? "");
    assert.equal(people(a), 19);
    assert.ok((a.optimality.manpowerLowerBound ?? 99) < 19, "without the policy fewer could meet it");
    assert.equal(a.optimality.provenOptimal, true, "19 = the fewest the policy allows");
    assert.match(a.optimality.note, /Without the policy the target might be met with fewer operators \(predicted-output lower bound \d+\); the policy minimum 19 applies\./);
    assert.equal(a.layout?.settings.plannedMP, 20, "Planned MP stays the reference (not rewritten to N)");
  });

  it("customer target infeasible within the allowed range → clear policy message, no layout", () => {
    const a = optimizeMinManpower(hoodie(20, 300));
    assert.equal(a.status, "infeasible");
    assert.equal(a.layout, null);
    // 300 is beyond the line itself (Hoodie tops out near 120 pcs/hr: all OVL machines in use).
    // Same best output as before; extra operators that add no output are no
    // longer counted (approved 2026-12-15), so at most the former 19 people.
    const m = /^Target 300\.00 pcs\/hr is above what this line can produce: the best layout reaches 119\.78 pcs\/hr with (\d+) people/.exec(a.reason ?? "");
    assert.ok(m && Number(m[1]) <= 19, a.reason ?? "");
    assert.match(a.reason ?? "", /all 9 OVL machines are in use at the bottleneck "Sleeve Attach"/);
    assert.match(a.reason ?? "", /This is not caused by the manpower policy \(allowed 19–21 people \(Planned MP 20 ± 5 %\)\)\./);
  });

  it("never goes above the policy maximum", () => {
    for (const target of [100, 150, 180]) {
      const a = optimizeMinManpower(hoodie(20, target));
      if (a.status === "ok") assert.ok(people(a) >= 19 && people(a) <= 21, `target ${target}: ${people(a)}`);
      else assert.match(a.reason ?? "", /infeasible under the current manpower policy|above what this line can produce/);
    }
  });
});

describe("Manpower policy — Best Skill Fit", () => {
  it("keeps Max Output's headcount (inside the range) and the 95 % output floor; never trades the policy for skill margin", () => {
    const input = hoodie(20, null);
    const max = optimizeMaxOutput(input);
    const best = optimizeBestSkillFit(input, max);
    assert.equal(best.status, "ok", best.reason ?? "");
    assert.equal(people(best), people(max));
    assert.ok(people(best) >= 19 && people(best) <= 21);
    assert.ok((best.evaluation?.metrics.kpis.predictedOutput ?? 0) >= 0.95 * (max.evaluation?.metrics.kpis.predictedOutput ?? 0) - 1e-9);
    assert.match(best.optimality.note, /manpower policy is never traded for skill margin/);
  });
});

describe("Manpower policy — all three objectives, every style (final guard)", () => {
  for (const c of styleCases()) {
    it(`${c.input.ob.length} operations, Planned MP ${c.input.settings.plannedMP}: every result is inside the range, carries the reference Planned MP and the policy check`, () => {
      const range = manpowerRange(c.input.settings.plannedMP, 0.05)!;
      for (const a of c.alternatives) {
        if (a.status !== "ok") {
          if (a.objective === "minManpower") assert.match(a.reason ?? "", /manpower policy|not achievable|no qualified/);
          continue;
        }
        assert.ok(people(a) >= range.min && people(a) <= range.max, `${a.objective}: ${people(a)} people, allowed ${range.min}–${range.max}`);
        assert.equal(a.layout?.settings.plannedMP, c.input.settings.plannedMP, `${a.objective}: Planned MP unchanged`);
        assert.ok(!a.evaluation?.constraints.warnings.some((w) => w.code.startsWith("MANPOWER_")));
      }
    });
  }

  it("a stored document of each result is valid on the board too (same policy, same evaluation)", () => {
    for (const c of styleCases()) for (const d of c.docs) {
      assert.ok(!evaluateDocument(d).constraints.warnings.some((w) => w.code.startsWith("MANPOWER_")), d.name);
    }
  });
  // "Reported, never padded" (a 1-person result under a 2-person policy) is in
  // maxOutput/maxOutputRegroup.test.ts ("…under the default policy…").
});
