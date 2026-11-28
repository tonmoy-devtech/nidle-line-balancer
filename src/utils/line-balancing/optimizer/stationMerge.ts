// ─── Merging stations into one-operator units ───────────────────────────────
// nidle "merged workstations": one operator works several WS and shares 60
// minutes across them. Two units merge when neither contains a split station,
// their combined standard load ≤ the target cycle, and at least one present
// operator is qualified for every machine / TR operation in both. Greedy:
// lightest qualifying pair first (deterministic tie-break by index).
import { EPSILON } from "../lineBalancingConstants.ts";
import type { BuildDecision, StationPlan } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { canStaff, unitLoad, type AssignmentContext } from "./operatorAssignment.ts";

/**
 * @param stopAt merge only until at most this many units remain; null = merge every qualifying pair.
 */
export function mergeUnits(
  ctx: AssignmentContext,
  plan: StationPlan,
  cycle: number,
  stopAt: number | null,
): { units: number[][]; decisions: BuildDecision[] } {
  let units = plan.units.map((u) => [...u]);
  const decisions: BuildDecision[] = [];
  const mergeable = (u: number[]) => u.every((i) => plan.stations[i]?.split === null && plan.stations[i]?.support === null);

  while (stopAt === null || units.length > stopAt) {
    let best: { a: number; b: number; load: number } | null = null;
    for (let a = 0; a < units.length; a++) {
      const ua = units[a] as number[];
      if (!mergeable(ua)) continue;
      for (let b = a + 1; b < units.length; b++) {
        const ub = units[b] as number[];
        if (!mergeable(ub)) continue;
        const combined = [...ua, ...ub];
        const load = unitLoad(plan, combined);
        if (load > cycle + EPSILON) continue;
        if (best !== null && load >= best.load - EPSILON) continue;
        if (!canStaff(ctx, plan, combined)) continue;
        best = { a, b, load };
      }
    }
    if (!best) break;
    const merged = [...(units[best.a] as number[]), ...(units[best.b] as number[])].sort((x, y) => x - y);
    decisions.push({ kind: "merged", stationIndex: merged[0], loadAfter: best.load, cycle, detail: merged.map((i) => `WS${i + 1}`).join("+") });
    units = units.filter((_, i) => i !== best.a && i !== best.b);
    units.push(merged);
    units.sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0));
  }
  return { units, decisions };
}
