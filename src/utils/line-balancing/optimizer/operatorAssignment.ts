// ─── Operator assignment ────────────────────────────────────────────────────
// For a FIXED station plan, operators are assigned to operator units by exact
// bipartite matching (Kuhn's augmenting paths) inside a binary search:
//   • bottleneckAssignment — minimises the largest predicted unit cycle time
//     (exact for that criterion; for split operations the per-station value is
//     a conservative upper bound of the engine's pooled workload).
//   • maximinAssignment — maximises the smallest skill margin, optionally under
//     a cycle-time bound (exact for that criterion).
// Hard rules: present, unused, machine skill ≥ minimum on every machine of the
// unit (utils/skillRule.ts — the same rule as manual layouts, including a
// missing record), trained for every TR operation (both PROVISIONAL, configurable).
import { buildPerformanceLookup, resolvePerformance, type PerformanceLookup } from "../operatorPerformance.ts";
import { WarningCollector } from "../lineBalancingValidation.ts";
import { buildSkillIndex, skillMarginOf, skillVerdict } from "../skillRule.ts";
import type { ResolvedPerformance } from "../../../types/pre-production/lineBalancing.types.ts";
import type {
  OptimizerInput,
  OptimizerOperator,
  ProvisionalRules,
  StationPlan,
} from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { TaskGraph, TaskInfo } from "./taskGraph.ts";

export type RejectReason = "absent" | "skill" | "training";

export interface AssignmentContext {
  graph: TaskGraph;
  operators: OptimizerOperator[];
  rules: ProvisionalRules;
  skill: (operatorId: string, mcType: string) => number | undefined;
  performance: (operatorId: string, seq: number) => ResolvedPerformance;
}

export function createAssignmentContext(graph: TaskGraph, input: OptimizerInput, rules: ProvisionalRules): AssignmentContext {
  const skills = buildSkillIndex(input.machineSkills);
  const lookup: PerformanceLookup = buildPerformanceLookup(
    { operationHistory: input.operationHistory, machineSkills: input.machineSkills }, new WarningCollector());
  return {
    graph,
    operators: [...input.operators].sort((a, b) => a.id.localeCompare(b.id)),
    rules,
    skill: (id, mc) => skills.get(id, mc),
    performance: (id, seq) => resolvePerformance(lookup, id, seq, graph.tasks.get(seq)?.mcType ?? ""),
  };
}

export const unitTasks = (graph: TaskGraph, plan: StationPlan, unit: readonly number[]): TaskInfo[] => {
  const seqs = new Set<number>();
  for (const i of unit) {
    const st = plan.stations[i];
    if (!st) continue;
    for (const t of st.tasks) seqs.add(t.seq);
    if (st.support) seqs.add(st.support.seq);
  }
  return [...seqs].map((s) => graph.tasks.get(s)).filter((t): t is TaskInfo => t !== undefined);
};

export const unitMachines = (plan: StationPlan, unit: readonly number[]): string[] =>
  [...new Set(unit.map((i) => plan.stations[i]?.machine).filter((m): m is string => typeof m === "string"))];

/**
 * Standard cycle of the unit's own work (min/pc). A station that gives `sup`
 * support minutes keeps 60 − sup minutes for its own load S, so its own work
 * runs at S × 60 ÷ (60 − sup) — the same value the engine's F12 produces.
 */
export function unitLoad(plan: StationPlan, unit: readonly number[]): number {
  let load = 0;
  for (const i of unit) {
    const st = plan.stations[i];
    if (!st) continue;
    const sup = st.support?.minutes ?? 0;
    load += sup > 0 ? (st.load * 60) / (60 - sup) : st.load;
  }
  return load;
}

export function rejectReason(ctx: AssignmentContext, plan: StationPlan, unit: readonly number[], op: OptimizerOperator): RejectReason | null {
  if (!op.present) return "absent";
  for (const mc of unitMachines(plan, unit)) {
    const verdict = skillVerdict(ctx.skill(op.id, mc), ctx.rules.minSkillPerformance, ctx.rules.allowMissingSkill ?? false);
    if (verdict === "below" || verdict === "missing") return "skill";
  }
  if (ctx.rules.enforceTraining) {
    const trained = new Set(op.trainedOperations);
    if (unitTasks(ctx.graph, plan, unit).some((t) => t.trainingRequired && !trained.has(t.operation))) return "training";
  }
  return null;
}

/** Predicted unit cycle = unit load ÷ slowest performance of the operator on the unit's tasks. */
export function predictedUnitCycle(ctx: AssignmentContext, plan: StationPlan, unit: readonly number[], operatorId: string): number {
  const tasks = unitTasks(ctx.graph, plan, unit);
  const minPerf = Math.min(...tasks.map((t) => ctx.performance(operatorId, t.seq).performance));
  return unitLoad(plan, unit) / minPerf;
}

/** Smallest (machine skill − minimum) over the unit's machines; +∞ for helper-only units. */
export function skillMargin(ctx: AssignmentContext, plan: StationPlan, unit: readonly number[], operatorId: string): number {
  const machines = unitMachines(plan, unit);
  if (machines.length === 0) return Number.POSITIVE_INFINITY;
  return Math.min(...machines.map((mc) => skillMarginOf(ctx.skill(operatorId, mc), ctx.rules.minSkillPerformance, ctx.rules.allowMissingSkill ?? false)));
}

export function canStaff(ctx: AssignmentContext, plan: StationPlan, unit: readonly number[]): boolean {
  return ctx.operators.some((op) => rejectReason(ctx, plan, unit, op) === null);
}

interface Edge { operatorId: string; cycle: number; margin: number }

/**
 * Qualified operators of each unit with their predicted cycle and skill margin.
 * Edges depend only on the unit's stations, so a caller that scores many
 * groupings of the SAME stations may pass a cache (key = station indices);
 * a cache must never be shared between plans whose stations differ.
 */
export type UnitEdgeCache = Map<string, Edge[]>;

function edgesFor(ctx: AssignmentContext, plan: StationPlan, cache?: UnitEdgeCache): Edge[][] {
  return plan.units.map((unit) => {
    const key = unit.join(",");
    const hit = cache?.get(key);
    if (hit) return hit;
    const edges = ctx.operators
      .filter((op) => rejectReason(ctx, plan, unit, op) === null)
      .map((op) => ({ operatorId: op.id, cycle: predictedUnitCycle(ctx, plan, unit, op.id), margin: skillMargin(ctx, plan, unit, op.id) }))
      .sort((a, b) => a.cycle - b.cycle || a.operatorId.localeCompare(b.operatorId));
    cache?.set(key, edges);
    return edges;
  });
}

/** Kuhn's algorithm. Returns operator id per unit, or null when no perfect matching exists. */
export function perfectMatching(candidates: readonly (readonly string[])[]): string[] | null {
  const owner = new Map<string, number>();
  const tryUnit = (u: number, seen: Set<string>): boolean => {
    for (const op of candidates[u] ?? []) {
      if (seen.has(op)) continue;
      seen.add(op);
      const holder = owner.get(op);
      if (holder === undefined || tryUnit(holder, seen)) {
        owner.set(op, u);
        return true;
      }
    }
    return false;
  };
  for (let u = 0; u < candidates.length; u++) if (!tryUnit(u, new Set())) return null;
  const result: string[] = new Array<string>(candidates.length).fill("");
  for (const [op, u] of owner) result[u] = op;
  return result;
}

export interface AssignmentResult { assignment: string[]; maxCycle: number; minMargin: number }

function summarize(edges: Edge[][], assignment: string[]): AssignmentResult {
  let maxCycle = 0;
  let minMargin = Number.POSITIVE_INFINITY;
  assignment.forEach((id, u) => {
    const e = edges[u]?.find((x) => x.operatorId === id);
    if (!e) return;
    maxCycle = Math.max(maxCycle, e.cycle);
    minMargin = Math.min(minMargin, e.margin);
  });
  return { assignment, maxCycle, minMargin };
}

export interface BottleneckOptions {
  /** See UnitEdgeCache. */
  cache?: UnitEdgeCache;
  /**
   * Pruning for searches: return null when the result cannot be below this
   * value (some unit's FASTEST qualified operator is already at or above it).
   */
  below?: number;
}

/** Exact: minimise the largest predicted unit cycle. */
export function bottleneckAssignment(ctx: AssignmentContext, plan: StationPlan, options: BottleneckOptions = {}): AssignmentResult | null {
  const edges = edgesFor(ctx, plan, options.cache);
  if (edges.some((e) => e.length === 0)) return null;
  // Lower bound: every unit needs at least its fastest qualified operator, so
  // no threshold below it can have a perfect matching (result unchanged).
  const lowerBound = Math.max(...edges.map((e) => (e[0] as Edge).cycle));
  if (options.below !== undefined && lowerBound >= options.below) return null;
  const thresholds = [...new Set(edges.flat().map((e) => e.cycle))].filter((t) => t >= lowerBound).sort((a, b) => a - b);
  const match = (t: number) => perfectMatching(edges.map((list) => list.filter((e) => e.cycle <= t).map((e) => e.operatorId)));
  let lo = 0;
  let hi = thresholds.length - 1;
  if (match(thresholds[hi] as number) === null) return null;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (match(thresholds[mid] as number)) hi = mid;
    else lo = mid + 1;
  }
  const assignment = match(thresholds[lo] as number);
  return assignment ? summarize(edges, assignment) : null;
}

/** Exact: maximise the smallest skill margin, with every unit cycle ≤ cycleBound. */
export function maximinAssignment(ctx: AssignmentContext, plan: StationPlan, cycleBound: number): AssignmentResult | null {
  const edges = edgesFor(ctx, plan).map((list) => list.filter((e) => e.cycle <= cycleBound + 1e-12));
  if (edges.some((e) => e.length === 0)) return null;
  const finite = [...new Set(edges.flat().map((e) => e.margin).filter((m) => Number.isFinite(m)))].sort((a, b) => b - a);
  const levels = [...finite, Number.NEGATIVE_INFINITY];
  const match = (t: number) => perfectMatching(edges.map((list) => list.filter((e) => e.margin >= t).map((e) => e.operatorId)));
  // largest margin level (index smallest) that still has a perfect matching
  let lo = 0;
  let hi = levels.length - 1;
  if (match(levels[hi] as number) === null) return null;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (match(levels[mid] as number)) hi = mid;
    else lo = mid + 1;
  }
  const assignment = match(levels[lo] as number);
  return assignment ? summarize(edges, assignment) : null;
}

/** Counts why operators were rejected for a unit (for explanations). */
export function rejectionCounts(ctx: AssignmentContext, plan: StationPlan, unit: readonly number[]): Record<RejectReason | "eligible", number> {
  const counts: Record<RejectReason | "eligible", number> = { absent: 0, skill: 0, training: 0, eligible: 0 };
  for (const op of ctx.operators) counts[rejectReason(ctx, plan, unit, op) ?? "eligible"] += 1;
  return counts;
}
