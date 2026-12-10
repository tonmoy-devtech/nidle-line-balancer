// AI Suggest cards — customer target status and the Max Output vs Best Skill Fit
// smallest-skill-margin comparison (display facts only; no engine change).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { runOptimizerJob } from "../../optimizer/optimizerJob.ts";
import { meetsTargetOutput } from "../../optimizer/objectives.ts";
import { deriveWizard, initialWizardState, wizardReducer, type WizardAction, type WizardState } from "../../wizard/wizardState.ts";
import { minManpowerTarget, skillMarginComparison, targetStatus } from "../../suggestPresentation.ts";
import type { LayoutAlternative } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

const style = D.styles[1]!;
const apply = (s: WizardState, ...actions: WizardAction[]) => actions.reduce(wizardReducer, s);
const ready = (target: string) => apply(initialWizardState(),
  { type: "setStyle", styleId: style.id, defaultName: "TS · Line 03" },
  { type: "setLine", lineId: "L03", defaultName: "TS · Line 03" },
  { type: "setSetting", field: "plannedMP", text: String(style.ob.length) },
  { type: "setSetting", field: "targetOutputPerHour", text: target },
);
const runWith = (target: string) => {
  const input = deriveWizard(D, ready(target)).input!;
  return { input, job: runOptimizerJob(input) };
};

/** A minimal ok alternative carrying only what the comparison reads. */
const withMargin = (objective: LayoutAlternative["objective"], minSkillMargin: number | null, status: LayoutAlternative["status"] = "ok") =>
  ({ objective, status, skillFit: { minSkillMargin, averagePerformance: null, historyBackedShare: null } }) as unknown as LayoutAlternative;

describe("AI Suggest cards — customer target status", () => {
  it("every ok alternative gets the engine's own meets/below verdict against the entered target", () => {
    const { input, job } = runWith("100");
    const target = minManpowerTarget(input);
    for (const alt of job.alternatives.filter((a) => a.status === "ok")) {
      const s = targetStatus(alt, target);
      assert.notEqual(s.kind, "noTarget");
      if (s.kind === "noTarget") continue;
      assert.equal(s.target, 100);
      assert.equal(s.predicted, alt.evaluation!.metrics.kpis.predictedOutput);
      assert.equal(s.kind === "meets", meetsTargetOutput(alt.evaluation!, 100));
    }
  });

  it("an unreachable target reads Below Target on every card", () => {
    const { input, job } = runWith("100000");
    const target = minManpowerTarget(input);
    for (const alt of job.alternatives.filter((a) => a.objective !== "minManpower")) {
      assert.equal(targetStatus(alt, target).kind, "below");
    }
  });

  it("no target → noTarget, predicted output still reported", () => {
    const { input, job } = runWith("");
    const target = minManpowerTarget(input);
    const max = job.alternatives[0]!;
    assert.deepEqual(targetStatus(max, target), { kind: "noTarget", predicted: max.evaluation!.metrics.kpis.predictedOutput });
  });
});

describe("AI Suggest cards — smallest skill margin comparison", () => {
  it("reads both margins from the engine results, side by side", () => {
    const { job } = runWith("100");
    const c = skillMarginComparison(job.alternatives)!;
    assert.equal(c.maxOutput, job.alternatives[0]!.skillFit!.minSkillMargin);
    assert.equal(c.bestSkillFit, job.alternatives[2]!.skillFit!.minSkillMargin);
    assert.notEqual(c.outcome, null);
  });

  it("classifies improved / same / lower with the engine tie tolerance", () => {
    assert.equal(skillMarginComparison([withMargin("maxOutput", 0.21), withMargin("bestSkillFit", 0.4)])!.outcome, "improved");
    assert.equal(skillMarginComparison([withMargin("maxOutput", 0.21), withMargin("bestSkillFit", 0.21 + 1e-12)])!.outcome, "same");
    assert.equal(skillMarginComparison([withMargin("maxOutput", 0.21), withMargin("bestSkillFit", 0.1)])!.outcome, "lower");
  });

  it("no comparison without both results; no outcome without both margins", () => {
    assert.equal(skillMarginComparison([withMargin("maxOutput", 0.2)]), null);
    assert.equal(skillMarginComparison([withMargin("maxOutput", 0.2), withMargin("bestSkillFit", 0.3, "infeasible")]), null);
    assert.deepEqual(skillMarginComparison([withMargin("maxOutput", null), withMargin("bestSkillFit", 0.3)]),
      { maxOutput: null, bestSkillFit: 0.3, outcome: null });
  });
});

describe("AI Suggest cards — short optimality summary", () => {
  it("every alternative with a layout has a one-line summary; the full method and note are kept", () => {
    for (const target of ["100", ""]) {
      const { job } = runWith(target);
      for (const alt of job.alternatives.filter((a) => a.status === "ok")) {
        const s = alt.optimality.summary ?? "";
        assert.ok(s.length > 0 && s.length <= 120, `${alt.objective}: "${s}" (${s.length} chars)`);
        assert.ok(!s.includes("Manpower policy"), "the manpower line is shown separately on the card");
        assert.ok(alt.optimality.method.length > 0 && alt.optimality.note.length > s.length, "full text unchanged");
      }
    }
  });

  it("each objective's summary carries its own engine numbers", () => {
    const { job } = runWith("100");
    const [max, min, best] = job.alternatives;
    if (max?.status === "ok") assert.match(max.optimality.summary ?? "", /Ceiling for \d+ operators: \d+\.\d{2} pcs\/hr\.|Proven best/);
    if (min?.status === "ok") assert.match(min.optimality.summary ?? "", /^\d+ operators/);
    if (best?.status === "ok") assert.match(best.optimality.summary ?? "", /≥ 95 % of it/);
  });

  it("an alternative without a layout has no summary (its reason is shown instead)", () => {
    const { job } = runWith("");
    const notRun = job.alternatives.find((a) => a.status === "notRun");
    assert.equal(notRun?.optimality.summary, undefined);
  });
});
