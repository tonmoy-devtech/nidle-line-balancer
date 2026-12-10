// Best Skill Fit never gives up output for no gain in safety: when the safer
// (maximin) assignment cannot raise the smallest skill margin, Maximum
// Output's own assignment is kept.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { generateAlternatives } from "../../optimizer/objectives.ts";
import type { LayoutAlternative } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

const run = (styleId: string, line: string, plannedMP: number, npt = 5) => generateAlternatives(optimizerInputForStyle(D, styleId, line, {
  plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: 100, expectedNptPct: npt, supportMode: "minutes",
})!) as [LayoutAlternative, LayoutAlternative, LayoutAlternative];
const out = (a: LayoutAlternative) => a.evaluation?.metrics.kpis.predictedOutput ?? 0;
const margin = (a: LayoutAlternative) => a.skillFit?.minSkillMargin ?? null;

describe("Best Skill Fit — tie on the smallest skill margin", () => {
  it("Hoodie, Line 01, Planned MP 20 (the reported case): same margin 0.24 → Maximum Output's output is kept", () => {
    const [max, , best] = run("STY-HOOD-03", "L01", 20, 0);
    assert.equal(best.status, "ok");
    assert.equal(margin(best), margin(max));
    assert.equal(out(best), out(max), "was 116.4 vs 119.8 before the fix");
    assert.deepEqual(best.assignment, max.assignment);
    assert.equal(best.optimality.summary, "Maximum Output's operators kept: no safer assignment exists, so no output is lost.");
    assert.match(best.optimality.note, /the Maximum Output assignment is kept, so no output is lost/);
  });

  it("across every style, line and Planned MP: never a lower margin, and never less output on a tie", () => {
    let ties = 0;
    let improved = 0;
    for (const st of D.styles) for (const line of ["L01", "L07"]) for (const mp of [st.ob.length - 2, st.ob.length, st.ob.length + 4]) {
      const [max, , best] = run(st.id, line, mp);
      if (max.status !== "ok" || best.status !== "ok") continue;
      const mm = margin(max);
      const bm = margin(best);
      if (mm === null || bm === null) continue;
      assert.ok(bm >= mm - 1e-9, `${st.item} ${line} MP ${mp}: margin ${bm} < ${mm}`);
      if (Math.abs(bm - mm) <= 1e-9) {
        ties++;
        assert.ok(out(best) >= out(max) - 1e-9, `${st.item} ${line} MP ${mp}: tie but output ${out(best)} < ${out(max)}`);
      } else {
        improved++;
        assert.ok(out(best) >= 0.95 * out(max) - 1e-9, "a real safety gain may cost at most 5 % output");
      }
    }
    assert.ok(ties > 0 && improved > 0, `covers both cases (ties ${ties}, improved ${improved})`);
  });
});
