// Phase 4e — analytics view models: charts use engine workload / load (not SMV),
// what-if deltas equal two engine runs, skill heat-map is a lookup.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit } from "../../layoutEdits.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { operationWorkloadChart, settingsWhatIf, unitLoadChart } from "../../analytics.ts";
import { allFeaturesDoc, deepFreeze, feasibleDoc } from "../phase4b/phase4bFixtures.ts";

describe("Phase 4e — analytics", () => {
  const doc = feasibleDoc();
  const e = evaluateDocument(doc);

  it("workload chart: one bar per operation with the engine workload, status and limits; widths 0–100 %", () => {
    const c = operationWorkloadChart(e);
    assert.equal(c.bars.length, e.metrics.operations.length);
    c.bars.forEach((b, i) => {
      const op = e.metrics.operations[i]!;
      assert.equal(b.value, op.workload);
      assert.equal(b.predicted, op.predictedWorkload);
      assert.equal(b.status, op.controlStatus);
      assert.ok(b.pct >= 0 && b.pct <= 100);
    });
    assert.deepEqual(c.lines.map((l) => [l.key, l.value]), [["cl", e.metrics.kpis.pitchTime], ["ucl", e.metrics.kpis.ucl], ["lcl", e.metrics.kpis.lcl]]);
    const top = c.bars.reduce((m, b) => Math.max(m, b.pct), 0);
    assert.ok(top < 100, "5 % headroom");
  });

  it("load chart: one bar per active unit with the engine (merged F19) load", () => {
    const f = allFeaturesDoc();
    const ef = evaluateDocument(f);
    const c = unitLoadChart(ef);
    const active = ef.metrics.units.filter((u) => u.active);
    assert.deepEqual(c.bars.map((b) => b.value), active.map((u) => u.load));
    assert.ok(c.bars.some((b) => b.label === "WS6 + WS7"));
  });

  it("settings what-if: deltas equal the engine run on the edited copy; the document is untouched", () => {
    const frozen = deepFreeze(structuredClone(doc));
    const r = settingsWhatIf(frozen, e, { plannedMP: doc.layout.settings.plannedMP + 2, expectedNptPct: 10 });
    assert.ok(r.ok);
    if (!r.ok) return;
    const edited = applyEdit(doc.layout, { kind: "updateSettings", patch: { plannedMP: doc.layout.settings.plannedMP + 2, expectedNptPct: 10 } });
    assert.ok(edited.ok);
    if (!edited.ok) return;
    const after = evaluateDocument({ ...doc, layout: edited.layout });
    assert.deepStrictEqual(r.after, after);
    const cl = r.rows.find((x) => x.key === "pitchTime")!;
    assert.equal(cl.before, e.metrics.kpis.pitchTime);
    assert.equal(cl.after, after.metrics.kpis.pitchTime);
    assert.equal(cl.delta, (after.metrics.kpis.pitchTime as number) - (e.metrics.kpis.pitchTime as number));
    assert.deepStrictEqual(frozen, doc);
  });

  it("settings what-if refuses values JSON cannot store", () => {
    const r = settingsWhatIf(doc, e, { expectedNptPct: Number.NaN });
    assert.equal(r.ok, false);
  });

});
