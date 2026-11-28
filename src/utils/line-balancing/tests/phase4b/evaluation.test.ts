// Phase 4b — live evaluation (A5, F1, F2), approval snapshot (B9), readiness (D9 blocking).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { constraintContextFor } from "../../optimizer/layoutMaterializer.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { approvedKpiSnapshot, compareWithApproved, evaluateDocument, evaluationContextFor } from "../../evaluationContext.ts";
import { approvalBlockers, suggestBlockers } from "../../layoutReadiness.ts";
import { ENGINE_VERSION } from "../../lineBalancingConstants.ts";
import { allFeaturesDoc, feasibleDoc, styleCases } from "./phase4bFixtures.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

describe("Phase 4b — A5/F1 evaluation of stored documents", () => {
  it("A5: the document's own context gives exactly the optimizer's evaluation, for every suggested layout", () => {
    let compared = 0;
    for (const c of styleCases()) {
      const rules = resolveRules(c.input.rules);
      for (const [i, alt] of c.alternatives.entries()) {
        if (!alt.layout) continue;
        const doc = c.docs.find((d) => d.origin.kind === alt.objective);
        assert.ok(doc, `document for ${alt.objective}`);
        const viaOptimizer = evaluateLayout(alt.layout, constraintContextFor(c.input, rules));
        assert.deepStrictEqual(evaluateDocument(doc as LayoutDocument), viaOptimizer, `alternative ${i}`);
        if (alt.evaluation) assert.deepStrictEqual(evaluateDocument(doc as LayoutDocument), alt.evaluation);
        compared++;
      }
    }
    assert.ok(compared >= 10, `${compared} compared`);
  });

  it("F1: the live-evaluation core is exactly evaluateLayout(layout, evaluationContextFor(doc))", () => {
    const doc = allFeaturesDoc();
    assert.deepStrictEqual(evaluateDocument(doc), evaluateLayout(doc.layout, evaluationContextFor(doc)));
  });

  it("training is only checked when the rule is on", () => {
    const doc = allFeaturesDoc();
    assert.ok(evaluationContextFor(doc).trainedOperations instanceof Map);
    assert.equal(evaluationContextFor({ ...doc, rules: { ...doc.rules, enforceTraining: false } }).trainedOperations, null);
  });

  it("F2: no engine arithmetic in React code (components, pages, hooks, layouts)", () => {
    const roots = ["src/components", "src/pages", "src/hooks", "src/layouts"];
    const files: string[] = [];
    const walk = (dir: string) => {
      for (const name of readdirSync(dir)) {
        const p = join(dir, name);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(tsx?|jsx?)$/.test(name)) files.push(p);
      }
    };
    roots.forEach(walk);
    assert.ok(files.length > 10);
    const forbidden = [/\s[*/]\s*60\b/, /\b60\s+[*/]\s/, /MINUTES_PER_HOUR/, /\bPERCENT\b/, /computeLayoutMetrics\(|validateLayoutConstraints\(/];
    const allowedEngineCalls = new Set(["src/pages/EngineStatus.tsx"]); // the engine smoke check calls the engine itself
    const offenders: string[] = [];
    for (const f of files) {
      const text = readFileSync(f, "utf8");
      for (const pattern of forbidden) {
        if (pattern.test(text) && !(allowedEngineCalls.has(f) && pattern.source.includes("computeLayoutMetrics"))) offenders.push(`${f}: ${pattern}`);
      }
    }
    assert.deepEqual(offenders, []);
  });
});

describe("Phase 4b — B9 approval snapshot", () => {
  it("matches its own live evaluation, and reports any difference and an engine version change", () => {
    const doc = feasibleDoc();
    const evaluation = evaluateDocument(doc);
    const approved: LayoutDocument = {
      ...doc, status: "approved",
      approval: { by: "IE", note: "", at: "2026-11-28T09:00:00.000Z", engineVersion: ENGINE_VERSION, kpiSnapshot: approvedKpiSnapshot(evaluation) },
    };
    const same = compareWithApproved(approved, evaluation);
    assert.equal(same?.matches, true);
    assert.equal(same?.engineVersionChanged, false);

    const altered: LayoutDocument = {
      ...approved,
      approval: { ...approved.approval!, engineVersion: "0.9.0", kpiSnapshot: { ...approved.approval!.kpiSnapshot, predictedOutput: 1, layoutMP: 99 } },
    };
    const diff = compareWithApproved(altered, evaluation);
    assert.equal(diff?.matches, false);
    assert.equal(diff?.engineVersionChanged, true);
    assert.deepEqual(diff?.differences.map((d) => d.field).sort(), ["layoutMP", "predictedOutput"]);
    assert.equal(compareWithApproved(doc, evaluation), null, "a draft has no approval to compare");
  });
});

describe("Phase 4b — D9 blocking", () => {
  it("an unconfirmed Manual SMV blocks AI Suggest and approval; infeasibility blocks only approval", () => {
    const doc = feasibleDoc();
    const evaluation = evaluateDocument(doc);
    assert.deepEqual(suggestBlockers(doc), []);
    assert.deepEqual(approvalBlockers(doc, evaluation), []);
    const pending: LayoutDocument = { ...doc, manualSmvReviews: [{ wsId: doc.layout.workstations[0]!.id, section: "assign", value: 0.2, confirmedSeqs: [1, 2], currentSeqs: [1] }] };
    assert.equal(suggestBlockers(pending)[0]?.code, "MANUAL_SMV_UNCONFIRMED");
    assert.match(suggestBlockers(pending)[0]?.message ?? "", /WS1 assigned section: M-SMV 0.2 was set for operations \[1, 2\]/);
    assert.equal(approvalBlockers(pending, evaluation)[0]?.code, "MANUAL_SMV_UNCONFIRMED");
    const infeasible = allFeaturesDoc();
    assert.deepEqual(suggestBlockers(infeasible), []);
    assert.equal(approvalBlockers(infeasible, evaluateDocument(infeasible)).some((b) => b.code === "NOT_FEASIBLE"), true);
  });
});
