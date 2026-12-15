// AI Suggest failure messages name the real cause and the fix (display text
// only — what the optimizer returns is unchanged). Line 01, NPT 5 %.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { runOptimizerJob } from "../../optimizer/optimizerJob.ts";
import { noResultCauses } from "../../suggestPresentation.ts";
import type { LayoutAlternative } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";

const run = (styleId: string, plannedMP: number, target: number) => runOptimizerJob(optimizerInputForStyle(D, styleId, "L01", {
  plannedMP, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: target, expectedNptPct: 5, supportMode: "minutes",
})!).alternatives as [LayoutAlternative, LayoutAlternative, LayoutAlternative];

describe("Trouser, Planned MP 25 ± 5 %, target 150 (the reported case): two separate causes", () => {
  const [max, min, best] = run("STY-TRS-04", 25, 150);

  it("Maximum Output: the line can use only 23 people (DNLS), with the fixes", () => {
    assert.equal(max.status, "infeasible");
    assert.equal(max.reason,
      "Planned MP 25 ± 5 % needs at least 24 people, but this line can use only 23: more operators add no output " +
      "(all 3 DNLS machines are in use at the bottleneck \"Side Seam Topstitch\"). To fix it: lower Planned MP to 24 (allowed 23–25), " +
      "raise the Manpower allowance to 8 % or add DNLS machines. No operator was added to make it fit.");
  });

  it("Minimum Manpower: 150 is above what the line can produce at any headcount — not the policy", () => {
    assert.equal(min.status, "infeasible");
    // Measured without the policy: the fewest people the search finds for the
    // line's best output (extra operators add none — approved 2026-12-15; was 23).
    const m = /^Target 150\.00 pcs\/hr is above what this line can produce: the best layout reaches 116\.\d{2} pcs\/hr with (\d+) people/.exec(min.reason ?? "");
    assert.ok(m && Number(m[1]) <= 23, min.reason ?? "");
    assert.match(min.reason ?? "", /all 3 DNLS machines are in use at the bottleneck "Side Seam Topstitch"/);
    assert.match(min.reason ?? "", /To fix it: lower the target to 116\.\d{2} pcs\/hr or less, or add DNLS machines\./);
    assert.match(min.reason ?? "", /This is not caused by the manpower policy \(allowed 24–26 people \(Planned MP 25 ± 5 %\)\)\./);
  });

  it("Best Skill Fit: says it depends on Maximum Output", () => {
    assert.equal(best.reason,
      "Not available: Best Skill Fit re-assigns operators on the Maximum Output layout, and Maximum Output has no feasible result. " +
      "Fix the cause shown on the Maximum Output card.");
  });

  it("the banner lists both causes once each (Best Skill Fit adds nothing new)", () => {
    assert.deepEqual(noResultCauses([max, min, best]), [max.reason, min.reason]);
  });
});

describe("Minimum Manpower — each cause has its own message", () => {
  it("the line meets the target but with fewer people than the policy minimum (Trouser, Planned MP 25, target 100)", () => {
    const [, min] = run("STY-TRS-04", 25, 100);
    assert.equal(min.status, "infeasible");
    // The fewest people that meet the target (at most the former 23); the fix
    // names the largest lower Planned MP whose ± 5 % range holds that headcount.
    const m = /^Target 100\.00 pcs\/hr is infeasible under the current manpower policy \(allowed 24–26 people \(Planned MP 25 ± 5 %\)\): this line meets it with (\d+) people, fewer than the policy minimum 24, because more operators add no output \(all 3 DNLS machines are in use at the bottleneck "Side Seam Topstitch"\)\. To fix it: lower Planned MP to (\d+) \(allowed (\d+)–(\d+)\), raise the Manpower allowance to \d+ % or add DNLS machines\. No operator was added to make it fit\.$/.exec(min.reason ?? "");
    assert.ok(m, min.reason ?? "");
    const [n, p, lo, hi] = [m[1], m[2], m[3], m[4]].map(Number) as [number, number, number, number];
    assert.ok(n <= 23, `${n} people`);
    assert.deepEqual([lo, hi], [Math.ceil(p * 0.95), Math.floor(p * 1.05)]);
    assert.ok(lo <= n && n <= hi, `Planned MP ${p} allows ${lo}–${hi}, layout needs ${n}`);
  });

  it("the target needs more operators than the policy maximum (Polo, Planned MP 5, target 50)", () => {
    const [, min] = run("STY-POLO-01", 5, 50);
    assert.equal(min.status, "infeasible");
    assert.match(min.reason ?? "", /^Target 50\.00 pcs\/hr is infeasible under the current manpower policy \(allowed 5 people \(Planned MP 5 ± 5 %\)\): it needs more operators than the policy allows\./);
    assert.match(min.reason ?? "", /To fix it: raise Planned MP or the Manpower allowance\. Manpower was not increased beyond the policy to reach it\.$/);
  });
});

describe("Banner causes", () => {
  it("empty while any objective has a layout; listed once each otherwise", () => {
    const ok = run("STY-HOOD-03", 20, 100);
    assert.ok(ok.some((a) => a.status === "ok"));
    assert.deepEqual(noResultCauses(ok), []);
    const same = { status: "infeasible", reason: "Same cause." } as const;
    const alts = [
      { ...same, objective: "maxOutput" },
      { ...same, objective: "minManpower" },
      { status: "infeasible", reason: "Depends on Maximum Output.", objective: "bestSkillFit" },
    ] as unknown as LayoutAlternative[];
    assert.deepEqual(noResultCauses(alts), ["Same cause."]);
  });

  it("a Minimum Manpower that was not run (no target) is not a cause", () => {
    const alts = [
      { status: "infeasible", reason: "Max cause.", objective: "maxOutput" },
      { status: "notRun", reason: "Needs a target.", objective: "minManpower" },
      { status: "infeasible", reason: "Depends.", objective: "bestSkillFit" },
    ] as unknown as LayoutAlternative[];
    assert.deepEqual(noResultCauses(alts), ["Max cause."]);
  });
});
