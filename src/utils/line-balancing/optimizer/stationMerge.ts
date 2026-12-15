// ─── Merging stations into one-operator units ───────────────────────────────
// nidle "merged workstations": one operator works several WS and shares 60
// minutes across them. Two units merge when neither contains a support
// station, their combined standard load ≤ the target cycle, their stations are
// close enough on the line (PROVISIONAL proximity rule), and at least one
// present operator is qualified for every machine / TR operation in both.
// Greedy: lightest qualifying pair first (deterministic tie-break by index).
//
// A split station (one share of a split operation) may join a merged unit
// (approved 2026-12-15): e.g. half of Neck Rib Attach + Neck Rib Join under
// one operator. The engine and the board already accept such a layout.
import { EPSILON } from "../lineBalancingConstants.ts";
import { largestPositionStep, proximityRuleActive } from "../workstationProximity.ts";
import type { BuildDecision, PlanStation, StationPlan } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { canStaff, unitLoad, type AssignmentContext } from "./operatorAssignment.ts";
import type { TaskGraph } from "./taskGraph.ts";

/** True when a unit (station indices = line positions) respects the proximity rule. */
export function unitWithinProximity(unit: readonly number[], maxGap: number | null | undefined): boolean {
  return !proximityRuleActive(maxGap) || largestPositionStep(unit) <= maxGap;
}

/**
 * Support proximity: a donor station at `donor` must be within maxGap line
 * positions of the nearest station where the supported operation is assigned.
 */
export function supportWithinProximity(assigned: readonly number[], donor: number, maxGap: number | null | undefined): boolean {
  if (!proximityRuleActive(maxGap) || assigned.length === 0) return true;
  return Math.min(...assigned.map((i) => Math.abs(i - donor))) <= maxGap;
}

/** True when every unit, and every support station, of the plan respects the proximity rule. */
export function planWithinProximity(plan: StationPlan, maxGap: number | null | undefined): boolean {
  if (!proximityRuleActive(maxGap)) return true;
  if (!plan.units.every((u) => largestPositionStep(u) <= maxGap)) return false;
  return plan.stations.every((st, i) => {
    if (!st.support) return true;
    const seq = st.support.seq;
    const assigned = plan.stations.map((s, j) => (s.tasks.some((t) => t.seq === seq) ? j : -1)).filter((j) => j >= 0);
    return supportWithinProximity(assigned, i, maxGap);
  });
}

/** A unit may be merged unless it holds a support station (its minutes assume a full hour). */
export const mergeableUnit = (plan: StationPlan, unit: readonly number[]): boolean =>
  unit.every((i) => plan.stations[i] !== undefined && plan.stations[i]?.support === null);

/**
 * @param stopAt merge only until at most this many units remain; null = merge every qualifying pair.
 * @param maxGap PROVISIONAL proximity rule (max line-position step inside a unit); null = not applied.
 */
export function mergeUnits(
  ctx: AssignmentContext,
  plan: StationPlan,
  cycle: number,
  stopAt: number | null,
  maxGap: number | null = null,
): { units: number[][]; decisions: BuildDecision[] } {
  let units = plan.units.map((u) => [...u]);
  const decisions: BuildDecision[] = [];

  while (stopAt === null || units.length > stopAt) {
    let best: { a: number; b: number; load: number } | null = null;
    for (let a = 0; a < units.length; a++) {
      const ua = units[a] as number[];
      if (!mergeableUnit(plan, ua)) continue;
      for (let b = a + 1; b < units.length; b++) {
        const ub = units[b] as number[];
        if (!mergeableUnit(plan, ub)) continue;
        const combined = [...ua, ...ub];
        if (!unitWithinProximity(combined, maxGap)) continue;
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

/**
 * Flow-order check of a plan (the rule of validateLayoutConstraints): every
 * operation starts at or after the LAST station of each predecessor.
 */
export function planRespectsPrecedence(graph: TaskGraph, plan: StationPlan): boolean {
  const first = new Map<number, number>();
  const last = new Map<number, number>();
  plan.stations.forEach((st, i) => {
    const seqs = [...st.tasks.map((t) => t.seq), ...(st.support ? [st.support.seq] : [])];
    for (const s of seqs) {
      if (!first.has(s)) first.set(s, i);
      last.set(s, i);
    }
  });
  for (const [seq, at] of first) {
    for (const p of graph.tasks.get(seq)?.preds ?? []) {
      const pl = last.get(p);
      if (pl !== undefined && at < pl) return false;
    }
  }
  return true;
}

/** Moves station `from` to index `to` (in the plan without it); unit indices follow. */
function moveStationTo(plan: StationPlan, from: number, to: number): StationPlan {
  const order = plan.stations.map((_, i) => i).filter((i) => i !== from);
  order.splice(to, 0, from);
  const newIndex = new Map(order.map((old, i) => [old, i]));
  return {
    cycle: plan.cycle,
    stations: order.map((old) => plan.stations[old] as PlanStation),
    units: plan.units.map((u) => u.map((i) => newIndex.get(i) as number).sort((a, b) => a - b)).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0)),
  };
}

/**
 * Proximity-aware merging (runs after mergeUnits when the proximity rule is
 * on). Two light units whose combined load fits the cycle, but which are too
 * far apart, can still share an operator when one of them is a single station
 * that may legally move next to the other: the move must keep the flow order
 * (planRespectsPrecedence) and every other merged unit's proximity. Greedy,
 * lightest qualifying pair first, deterministic. Machines and stations are
 * unchanged; only where a station stands on the line and who works it change.
 */
export function relocateAndMerge(
  ctx: AssignmentContext,
  graph: TaskGraph,
  plan: StationPlan,
  cycle: number,
  stopAt: number | null,
  maxGap: number | null,
): { plan: StationPlan; decisions: BuildDecision[] } {
  let current: StationPlan = { cycle: plan.cycle, stations: [...plan.stations], units: plan.units.map((u) => [...u]) };
  const decisions: BuildDecision[] = [];
  if (!proximityRuleActive(maxGap)) return { plan: current, decisions };
  while (stopAt === null || current.units.length > stopAt) {
    const pairs: { a: number; b: number; load: number }[] = [];
    const units = current.units;
    for (let a = 0; a < units.length; a++) {
      for (let b = 0; b < units.length; b++) {
        if (a === b) continue;
        const ua = units[a] as number[];
        const ub = units[b] as number[];
        // ua is the single station that moves next to ub.
        if (ua.length !== 1 || !mergeableUnit(current, ua) || !mergeableUnit(current, ub)) continue;
        if (unitWithinProximity([...ua, ...ub], maxGap)) continue; // mergeUnits already handles close pairs
        const load = unitLoad(current, [...ua, ...ub]);
        if (load <= cycle + EPSILON) pairs.push({ a, b, load });
      }
    }
    pairs.sort((x, y) => x.load - y.load || x.a - y.a || x.b - y.b);
    let applied: StationPlan | null = null;
    let label = "";
    for (const { a, b } of pairs) {
      const station = (units[a] as number[])[0] as number;
      const target = units[b] as number[];
      const lo = Math.min(...target);
      const hi = Math.max(...target);
      // Indices in the plan WITHOUT the moving station: right before or right after the target block.
      const shift = (i: number) => (i > station ? i - 1 : i);
      for (const to of [shift(hi) + 1, shift(lo)]) {
        const moved = moveStationTo(current, station, to);
        // The moved station joins the target unit (indices after the move).
        const targetMoved = target.map((i) => { const j = shift(i); return j >= to ? j + 1 : j; }).sort((x, y) => x - y);
        const key = targetMoved.join(",");
        const others = moved.units.filter((u) => !(u.length === 1 && u[0] === to) && u.join(",") !== key);
        const joined = [...targetMoved, to].sort((x, y) => x - y);
        const next: StationPlan = { ...moved, units: [...others, joined].sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0)) };
        if (!next.units.every((u) => unitWithinProximity(u, maxGap))) continue;
        if (!planRespectsPrecedence(graph, next)) continue;
        if (!canStaff(ctx, next, joined)) continue;
        applied = next;
        label = joined.map((i) => `WS${i + 1}`).join("+");
        break;
      }
      if (applied) break;
    }
    if (!applied) break;
    current = applied;
    decisions.push({ kind: "merged", cycle, detail: `${label} (a light station moved next to its partner, flow order kept)` });
  }
  return { plan: current, decisions };
}
