// ─── The three optimization objectives ──────────────────────────────────────
// Method (documented honestly — no global-optimality claim):
//   • Station layout: station-oriented RPW construction (heuristic) + binary
//     search on the target cycle + greedy merging, then deterministic
//     best-improvement local search (shift / extra split / support / unmerge /
//     re-pair), with regrouping of stations among operators when stuck.
//   • Operator assignment for a fixed station layout: exact bipartite matching.
//   • Every candidate is materialised and scored by evaluateLayout (the audited
//     engine + constraints + minute rule); only feasible candidates are kept.
import { evaluateLayout, type LayoutEvaluation } from "../layoutEvaluation.ts";
import { minimumManpower } from "../lineBalancingCalculations.ts";
import { normalizeMcType, nptFraction } from "../lineBalancingValidation.ts";
import { EPSILON, PERCENT } from "../lineBalancingConstants.ts";
import type { LayoutInput } from "../../../types/pre-production/lineBalancing.types.ts";
import type {
  BuildDecision,
  LayoutAlternative,
  OptimizationObjective,
  OptimizerInput,
  PlanStation,
  ProvisionalRules,
  StationPlan,
} from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { buildStations, equalizeStandaloneSplits, type SplitMode } from "./stationBuilder.ts";
import { mergeableUnit, mergeUnits, planWithinProximity, relocateAndMerge, supportWithinProximity, unitWithinProximity } from "./stationMerge.ts";
import { proximityRuleActive } from "../workstationProximity.ts";
import {
  bottleneckAssignment,
  createAssignmentContext,
  maximinAssignment,
  rejectReason,
  unitLoad,
  type AssignmentContext,
  type AssignmentResult,
  type UnitEdgeCache,
} from "./operatorAssignment.ts";
import { constraintContextFor, materializeLayout } from "./layoutMaterializer.ts";
import { buildTaskGraph, type TaskGraph, type TaskInfo } from "./taskGraph.ts";
import { resolveRules } from "./provisionalRules.ts";
import {
  CYCLE_SEARCH_ITERATIONS,
  DEFAULT_MAX_EVALUATIONS,
  IMPROVEMENT_EPSILON,
  MIN_MANPOWER_STEP_EVALUATIONS,
  MULTI_START_STEP,
  MULTI_START_STEPS,
  REGROUP_MAX_ROUNDS,
  LEGACY_BUDGET_SHARE,
  PHASE2_STARTS,
  RECLAIM_CANDIDATES,
  REMERGE_CANDIDATES,
  SUPPORT_MINUTE_STEP,
  TARGET_TOLERANCE,
} from "./optimizerConstants.ts";
import { machineUtilizationPct, skillFitSummary } from "./layoutSummaries.ts";
import { explainAlternative } from "./explanations.ts";
import type { ConstraintContext } from "../layoutConstraints.ts";
import { describeManpowerRange, manpowerRange, manpowerStatus, tolerancePctText, type ManpowerRange } from "../manpowerPolicy.ts";

export const OBJECTIVE_LABELS: Record<OptimizationObjective, string> = {
  maxOutput: "Maximum Production Output",
  minManpower: "Minimum Manpower",
  bestSkillFit: "Best Skill Fit / Lowest Risk",
};

export interface OptimizerSession {
  input: OptimizerInput;
  rules: ProvisionalRules;
  graph: TaskGraph;
  ctx: AssignmentContext;
  /**
   * Context for search candidates: every hard constraint EXCEPT the manpower
   * policy (intermediate plans — e.g. a one-station first attempt — are far
   * outside it; the policy is a property of the final result, not of each step).
   */
  constraintContext: ConstraintContext;
  /** Context for a final result: the search context + the manpower policy (= the stored document's). */
  finalContext: ConstraintContext;
  /** Allowed headcount around Planned MP; null when Planned MP or the tolerance is invalid. */
  manpower: ManpowerRange | null;
  maxEvaluations: number;
  evaluations: number;
  /** regroupUnits results by plan (multi-starts often build identical plans). */
  regroupMemo: Map<string, StationPlan | null>;
}

export interface Candidate {
  plan: StationPlan;
  assignment: AssignmentResult;
  layout: LayoutInput;
  evaluation: LayoutEvaluation;
}

/** Validates the input and prepares the shared structures. */
export function createSession(input: OptimizerInput): OptimizerSession | { reason: string } {
  const rules = resolveRules(input.rules);
  const graph = buildTaskGraph(input.ob, rules.assemblyPartNames, input.helperMachineTypes);
  const blocking = graph.warnings.filter((w) => w.severity === "error");
  if (blocking.length > 0) return { reason: `The OB cannot be balanced: ${blocking.map((w) => w.message).join(" ")}` };
  if (graph.tasks.size === 0) return { reason: "The OB has no operations." };
  return {
    input,
    rules,
    graph,
    ctx: createAssignmentContext(graph, input, rules),
    constraintContext: { ...constraintContextFor(input, rules), manpowerTolerance: null },
    finalContext: constraintContextFor(input, rules),
    manpower: manpowerRange(input.settings.plannedMP, rules.manpowerTolerance),
    maxEvaluations: input.maxEvaluations ?? DEFAULT_MAX_EVALUATIONS,
    evaluations: 0,
    regroupMemo: new Map(),
  };
}

/** Materialise + evaluate. Assignment defaults to the exact bottleneck assignment. */
export function realize(session: OptimizerSession, plan: StationPlan, assignment?: AssignmentResult | null): Candidate | null {
  // PROVISIONAL proximity rule: AI Suggest never proposes a merged unit whose
  // stations are too far apart (inserting / removing stations can stretch one).
  if (!planWithinProximity(plan, session.rules.mergedWorkstationMaxGap)) return null;
  const a = assignment ?? bottleneckAssignment(session.ctx, plan);
  if (!a) return null;
  const layout = materializeLayout(session.input, session.graph, plan, a.assignment);
  session.evaluations += 1;
  return { plan, assignment: a, layout, evaluation: evaluateLayout(layout, session.constraintContext) };
}

/** Build → merge → assign → evaluate at one target cycle. */
export function attemptAtCycle(
  session: OptimizerSession,
  cycle: number,
  stopAt: number | null,
  splitMode: SplitMode = "equal",
  relocate = false,
): { candidate: Candidate; decisions: BuildDecision[] } | { reason: string } {
  const built = buildStations(session.graph, cycle, session.rules, session.input.machineInventory, splitMode);
  if (!built.ok) return { reason: built.reason };
  const plan: StationPlan = { cycle, stations: built.stations, units: built.stations.map((_, i) => [i]) };
  const maxGap = session.rules.mergedWorkstationMaxGap ?? null;
  const merged = mergeUnits(session.ctx, plan, cycle, stopAt, maxGap);
  plan.units = merged.units;
  // Proximity rule on: light units that are far apart may still pair up when
  // one station can legally move next to the other (flow order kept).
  if (relocate) {
    const relocated = relocateAndMerge(session.ctx, session.graph, plan, cycle, stopAt, maxGap);
    plan.stations = relocated.plan.stations;
    plan.units = relocated.plan.units;
    merged.decisions.push(...relocated.decisions);
  }
  if (splitMode === "fill") equalizeStandaloneSplits(session.graph, plan.stations, plan.units);
  if (stopAt !== null && plan.units.length > stopAt) {
    return { reason: `At cycle ${cycle.toFixed(3)} the layout needs ${plan.units.length} operators (limit ${stopAt}).` };
  }
  const candidate = realize(session, plan);
  if (!candidate) return { reason: "No qualified, present operator for every station (skill / training / attendance)." };
  if (!candidate.evaluation.feasible) return { reason: "The generated layout breaks a hard constraint." };
  return { candidate, decisions: [...built.decisions, ...merged.decisions] };
}

// ── Plan editing helpers (immutable) ────────────────────────────────────────

const clonePlan = (p: StationPlan): StationPlan => ({
  cycle: p.cycle,
  stations: p.stations.map((s) => ({ ...s, tasks: s.tasks.map((t) => ({ ...t })), split: s.split ? { ...s.split } : null, support: s.support ? { ...s.support } : null })),
  units: p.units.map((u) => [...u]),
});

function insertStation(p: StationPlan, at: number, station: PlanStation): StationPlan {
  const next = clonePlan(p);
  next.stations.splice(at, 0, station);
  next.units = next.units.map((u) => u.map((i) => (i >= at ? i + 1 : i)));
  next.units.push([at]);
  next.units.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  return next;
}

function removeStation(p: StationPlan, at: number): StationPlan {
  const next = clonePlan(p);
  next.stations.splice(at, 1);
  next.units = next.units
    .map((u) => u.filter((i) => i !== at).map((i) => (i > at ? i - 1 : i)))
    .filter((u) => u.length > 0);
  return next;
}

function recomputeStation(graph: TaskGraph, st: PlanStation): void {
  st.load = st.tasks.reduce((s, t) => s + t.share * (graph.tasks.get(t.seq)?.smv ?? 0), 0);
  if (st.split === null) {
    const machineTask = st.tasks.map((t) => graph.tasks.get(t.seq)).find((t) => t && !t.isFree);
    st.machine = machineTask?.mcType ?? null;
  }
}

const stationsOf = (p: StationPlan, seq: number): number[] =>
  p.stations.map((s, i) => (s.tasks.some((t) => t.seq === seq) ? i : -1)).filter((i) => i >= 0);
const unitIndexOf = (p: StationPlan, stationIndex: number): number => p.units.findIndex((u) => u.includes(stationIndex));

/** Every station that does `seq`: its own tasks (split shares included) and support. Ascending. */
const stationsDoing = (p: StationPlan, seq: number): number[] =>
  p.stations.map((s, i) => (s.tasks.some((t) => t.seq === seq) || s.support?.seq === seq ? i : -1)).filter((i) => i >= 0);

/**
 * Stations where more work on `seq` keeps precedence (the rule of
 * validateLayoutConstraints: an op starts at or after the LAST station of each
 * predecessor): at or after the last station of every predecessor of `seq`,
 * and at or before the first station of every successor. Indices, inclusive;
 * lo > hi means no station qualifies.
 */
export function supportWindow(graph: TaskGraph, p: StationPlan, seq: number): { lo: number; hi: number } {
  const task = graph.tasks.get(seq);
  let lo = 0;
  let hi = p.stations.length - 1;
  for (const pred of task?.preds ?? []) {
    const at = stationsDoing(p, pred);
    if (at.length > 0) lo = Math.max(lo, at[at.length - 1] as number);
  }
  for (const succ of task?.succs ?? []) {
    const at = stationsDoing(p, succ);
    if (at.length > 0) hi = Math.min(hi, at[0] as number);
  }
  return { lo, hi };
}

// ── Moves ───────────────────────────────────────────────────────────────────

/** One more parallel station for `seq` (uses a spare operator). */
function moveExtraSplit(session: OptimizerSession, p: StationPlan, seq: number): StationPlan | null {
  const task = session.graph.tasks.get(seq) as TaskInfo;
  const at = stationsOf(p, seq);
  if (at.length === 0) return null;
  const first = p.stations[at[0] as number] as PlanStation;
  if (first.split) {
    const count = first.split.count + 1;
    let next = insertStation(p, (at[at.length - 1] as number) + 1, { ...first, tasks: [{ seq, share: 1 / count }], support: null, split: { seq, index: count, count } });
    for (const i of stationsOf(next, seq)) {
      const st = next.stations[i] as PlanStation;
      st.tasks = [{ seq, share: 1 / count }];
      st.load = task.smv / count;
      st.split = { seq, index: (st.split?.index ?? 1), count };
    }
    next = clonePlan(next);
    return next;
  }
  if (at.length !== 1) return null;
  const idx = at[0] as number;
  const st = p.stations[idx] as PlanStation;
  if (st.tasks.length === 1 && p.units[unitIndexOf(p, idx)]?.length === 1 && st.support === null) {
    const next = clonePlan(p);
    next.stations[idx] = { machine: task.isFree ? null : task.mcType, tasks: [{ seq, share: 0.5 }], load: task.smv / 2, split: { seq, index: 1, count: 2 }, support: null };
    return insertStation(next, idx + 1, { machine: task.isFree ? null : task.mcType, tasks: [{ seq, share: 0.5 }], load: task.smv / 2, split: { seq, index: 2, count: 2 }, support: null });
  }
  return moveIsolate(session, p, seq);
}

/**
 * Isolate an op from a shared (unsplit) station onto its own new station: before
 * the shared station when none of its predecessors is there, after it when none
 * of its successors is there (keeps precedence), otherwise not possible.
 */
function moveIsolate(session: OptimizerSession, p: StationPlan, seq: number): StationPlan | null {
  const task = session.graph.tasks.get(seq) as TaskInfo;
  const at = stationsOf(p, seq);
  if (at.length !== 1) return null;
  const idx = at[0] as number;
  const st = p.stations[idx] as PlanStation;
  if (st.split || st.support || st.tasks.length < 2) return null;
  const sharedSeqs = new Set(st.tasks.map((t) => t.seq));
  const predHere = task.preds.some((x) => sharedSeqs.has(x));
  const succHere = task.succs.some((x) => sharedSeqs.has(x));
  if (predHere && succHere) return null;
  const next = clonePlan(p);
  const shared = next.stations[idx] as PlanStation;
  shared.tasks = shared.tasks.filter((t) => t.seq !== seq);
  recomputeStation(session.graph, shared);
  return insertStation(next, predHere ? idx + 1 : idx, { machine: task.isFree ? null : task.mcType, tasks: [{ seq, share: 1 }], load: task.smv, split: null, support: null });
}

/** Move a whole (unsplit) task to a neighbouring unsplit station. */
function moveShift(session: OptimizerSession, p: StationPlan, seq: number, from: number, to: number): StationPlan | null {
  const task = session.graph.tasks.get(seq) as TaskInfo;
  const src = p.stations[from];
  const dst = p.stations[to];
  if (!src || !dst || src.split || dst.split || dst.support || src.support) return null;
  if (!task.isFree && dst.machine !== null && dst.machine !== task.mcType) return null;
  const dstTasks = dst.tasks.map((t) => session.graph.tasks.get(t.seq) as TaskInfo);
  if (dstTasks.length + 1 > session.rules.maxOperationsPerWorkstation) return null;
  if (new Set([...dstTasks, task].map((t) => t.part).filter((x) => x !== "")).size > session.rules.maxPartsPerWorkstation) return null;
  let next = clonePlan(p);
  const s = next.stations[from] as PlanStation;
  const d = next.stations[to] as PlanStation;
  s.tasks = s.tasks.filter((t) => t.seq !== seq);
  d.tasks.push({ seq, share: 1 });
  recomputeStation(session.graph, s);
  recomputeStation(session.graph, d);
  if (s.tasks.length === 0) next = removeStation(next, from);
  return next;
}

/**
 * Station `donor` gives support minutes to the (dedicated) stations of `seq`.
 * The donor must lie in supportWindow(): support work placed after a successor
 * (or before a predecessor) of `seq` would make pieces flow back up the line.
 */
function moveSupport(session: OptimizerSession, p: StationPlan, seq: number, donor: number): StationPlan | null {
  if (session.input.useSupport === false) return null;
  const task = session.graph.tasks.get(seq) as TaskInfo;
  const own = stationsOf(p, seq);
  const d = p.stations[donor];
  if (!d || own.includes(donor) || d.split || d.support || p.units[unitIndexOf(p, donor)]?.length !== 1) return null;
  // PROVISIONAL proximity: support comes from a station close to where the operation is done.
  if (!supportWithinProximity(own, donor, session.rules.mergedWorkstationMaxGap)) return null;
  const window = supportWindow(session.graph, p, seq);
  if (donor < window.lo || donor > window.hi) return null;
  if (own.some((i) => (p.stations[i]?.tasks.length ?? 0) !== 1)) return null; // receiving stations must be dedicated
  if (!task.isFree && d.machine !== task.mcType) return null;
  const donorTasks = d.tasks.map((t) => session.graph.tasks.get(t.seq) as TaskInfo);
  if (donorTasks.length + 1 > session.rules.maxOperationsPerWorkstation) return null;
  if (new Set([...donorTasks, task].map((t) => t.part).filter((x) => x !== "")).size > session.rules.maxPartsPerWorkstation) return null;
  // Equalise: smv / (60k + sup) = S / (60 − sup)  ⇒  sup = 60 (smv − k S) / (smv + S)
  const k = own.length;
  const raw = (60 * (task.smv - k * d.load)) / (task.smv + d.load);
  const minutes = Math.floor(raw / SUPPORT_MINUTE_STEP) * SUPPORT_MINUTE_STEP;
  if (!(minutes > 0) || minutes >= 60) return null;
  const next = clonePlan(p);
  (next.stations[donor] as PlanStation).support = { seq, minutes: Math.round(minutes * 10) / 10 };
  return next;
}

/**
 * Re-pair: split the merged unit `unitIndex` back into single stations and
 * merge ONE other pair of units instead (operator count unchanged).
 *
 * Candidates are every pair that is mergeable and that at least one present,
 * qualified operator can run, lightest standard load first; up to `limit` are
 * returned and the caller keeps the one with the best PREDICTED output (each is
 * materialised and scored by the engine). There is deliberately no
 * standard-cycle bound: a pair above the construction cycle can still beat the
 * predicted bottleneck, e.g. when the bottleneck is a mixed-machine unit (OVL +
 * BTN) that only one slow operator is qualified for, while two same-machine
 * stations can be merged under a fast operator.
 */
function moveRemerge(session: OptimizerSession, p: StationPlan, unitIndex: number, limit: number): { plan: StationPlan; merged: number[] }[] {
  const unit = p.units[unitIndex];
  if (!unit || unit.length < 2) return [];
  const freed = new Set(unit);
  const singles = p.units.filter((_, i) => i !== unitIndex);
  const pool = [...singles, ...unit.map((i) => [i])];
  const mergeable = (u: number[]) => mergeableUnit(p, u);
  const pairs: { a: number; b: number; load: number }[] = [];
  for (let a = 0; a < pool.length; a++) {
    for (let b = a + 1; b < pool.length; b++) {
      const ua = pool[a] as number[];
      const ub = pool[b] as number[];
      if (ua.every((i) => freed.has(i)) && ub.every((i) => freed.has(i))) continue; // would rebuild the same unit
      if (!mergeable(ua) || !mergeable(ub)) continue;
      if (!unitWithinProximity([...ua, ...ub], session.rules.mergedWorkstationMaxGap)) continue;
      pairs.push({ a, b, load: unitLoad(p, [...ua, ...ub]) });
    }
  }
  // Deterministic order: lightest first, then pool position.
  pairs.sort((x, y) => x.load - y.load || x.a - y.a || x.b - y.b);
  const out: { plan: StationPlan; merged: number[] }[] = [];
  for (const { a, b } of pairs) {
    if (out.length >= limit) break;
    const merged = [...(pool[a] as number[]), ...(pool[b] as number[])].sort((x, y) => x - y);
    if (!canStaffUnit(session, { ...p, units: [merged] }, merged)) continue;
    const next = clonePlan(p);
    next.units = [...pool.filter((_, i) => i !== a && i !== b).map((u) => [...u]), merged];
    next.units.sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0));
    out.push({ plan: next, merged });
  }
  return out;
}

/**
 * Regroup the stations among the SAME number of operator units (stations,
 * machines and precedence unchanged; only who works which stations changes).
 *
 * Greedy merging pairs stations by standard load only, which can create a unit
 * that just one slow operator is qualified for (e.g. OVL + BTN) and so caps
 * the line's predicted output. This hill-climb moves one station to another
 * unit, or swaps two stations between units, and keeps the change that most
 * lowers the exact bottleneck assignment's largest PREDICTED unit cycle — the
 * quantity that limits predicted output. Scoring uses the assignment only (no
 * engine run); the caller materialises the result and the engine decides.
 * Support stations never join a merged unit (same rule as merging); split
 * stations may, and every unit must respect the proximity rule.
 * Returns null when no regrouping is better.
 */
export function regroupUnits(session: OptimizerSession, p: StationPlan): StationPlan | null {
  const key = JSON.stringify([p.stations, p.units]);
  if (session.regroupMemo.has(key)) {
    const hit = session.regroupMemo.get(key) ?? null;
    return hit ? clonePlan(hit) : null;
  }
  const result = searchRegroup(session, p);
  session.regroupMemo.set(key, result);
  return result ? clonePlan(result) : null;
}

function searchRegroup(session: OptimizerSession, p: StationPlan): StationPlan | null {
  const cache: UnitEdgeCache = new Map();
  const movable = (i: number) => p.stations[i] !== undefined && p.stations[i]?.support === null;
  const maxGap = session.rules.mergedWorkstationMaxGap;
  const score = (units: number[][], below?: number): number | null =>
    units.every((u) => unitWithinProximity(u, maxGap))
      ? bottleneckAssignment(session.ctx, { ...p, units }, { cache, below })?.maxCycle ?? null
      : null;
  let units = p.units.map((u) => [...u].sort((a, b) => a - b));
  const start = score(units);
  if (start === null) return null;
  let current: number = start;
  let improved = false;
  for (let round = 0; round < REGROUP_MAX_ROUNDS; round++) {
    let best = null as { units: number[][]; cycle: number } | null;
    const consider = (next: number[][]) => {
      const bar = (best?.cycle ?? current) - IMPROVEMENT_EPSILON;
      const cycle = score(next, bar);
      if (cycle !== null && cycle < bar) best = { units: next, cycle };
    };
    const withUnits = (changes: Map<number, number[]>) =>
      units.map((u, k) => changes.get(k) ?? u).map((u) => [...u].sort((a, b) => a - b)).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
    for (let a = 0; a < units.length; a++) {
      const ua = units[a] as number[];
      for (let b = 0; b < units.length; b++) {
        if (a === b) continue;
        const ub = units[b] as number[];
        // Relocate station i: a → b (a keeps at least one station, so the operator count is unchanged).
        if (ua.length > 1 && ub.every(movable)) {
          for (const i of ua) {
            if (!movable(i)) continue;
            consider(withUnits(new Map([[a, ua.filter((x) => x !== i)], [b, [...ub, i]]])));
          }
        }
        // Swap station i (in a) with station j (in b); each pair once.
        if (a < b) {
          for (const i of ua) {
            if (!movable(i)) continue;
            for (const j of ub) {
              if (!movable(j)) continue;
              consider(withUnits(new Map([[a, ua.map((x) => (x === i ? j : x))], [b, ub.map((x) => (x === j ? i : x))]])));
            }
          }
        }
      }
    }
    if (best === null) break;
    const chosen: { units: number[][]; cycle: number } = best;
    units = chosen.units;
    current = chosen.cycle;
    improved = true;
  }
  if (!improved) return null;
  const next = clonePlan(p);
  next.units = units;
  return next;
}

function canStaffUnit(session: OptimizerSession, plan: StationPlan, unit: number[]): boolean {
  return session.input.operators.some((op) => rejectReason(session.ctx, plan, unit, op) === null);
}

function moveUnmerge(p: StationPlan, unitIndex: number): StationPlan | null {
  const unit = p.units[unitIndex];
  if (!unit || unit.length < 2) return null;
  const next = clonePlan(p);
  next.units.splice(unitIndex, 1, ...unit.map((i) => [i]));
  next.units.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0));
  return next;
}

/** Absorb a single-station unit's tasks into other stations with spare cycle (Min Manpower). */
/**
 * @param keepFlowOrder only stations inside each task's flow-order window
 *   (supportWindow) qualify — used by Max Output's reclaim moves. Minimum
 *   Manpower calls it without (its original behaviour; the engine rejects any
 *   precedence violation anyway).
 */
function moveAbsorb(session: OptimizerSession, p: StationPlan, unitIndex: number, cycle: number, keepFlowOrder = false): StationPlan | null {
  const unit = p.units[unitIndex];
  if (!unit || unit.length !== 1) return null;
  const idx = unit[0] as number;
  const src = p.stations[idx];
  if (!src || src.split || src.support) return null;
  let next = clonePlan(p);
  for (const t of src.tasks) {
    const task = session.graph.tasks.get(t.seq) as TaskInfo;
    const window = keepFlowOrder ? supportWindow(session.graph, next, t.seq) : null;
    let placed = false;
    for (let j = 0; j < next.stations.length && !placed; j++) {
      if (j === idx) continue;
      if (window && (j < window.lo || j > window.hi)) continue;
      const d = next.stations[j] as PlanStation;
      if (d.split || d.support) continue;
      if (!task.isFree && d.machine !== null && d.machine !== task.mcType) continue;
      const dUnit = next.units[unitIndexOf(next, j)] ?? [j];
      const unitLoadNow = dUnit.reduce((s, i) => s + (next.stations[i]?.load ?? 0), 0);
      if (unitLoadNow + task.smv > cycle + EPSILON) continue;
      const dTasks = d.tasks.map((x) => session.graph.tasks.get(x.seq) as TaskInfo);
      if (dTasks.length + 1 > session.rules.maxOperationsPerWorkstation) continue;
      if (new Set([...dTasks, task].map((x) => x.part).filter((x) => x !== "")).size > session.rules.maxPartsPerWorkstation) continue;
      d.tasks.push({ seq: t.seq, share: 1 });
      recomputeStation(session.graph, d);
      placed = true;
    }
    if (!placed) return null;
  }
  (next.stations[idx] as PlanStation).tasks = [];
  next = removeStation(next, idx);
  return next;
}

// ── Local search ────────────────────────────────────────────────────────────

const predicted = (c: Candidate) => c.evaluation.metrics.kpis.predictedOutput ?? 0;

/** Relative tolerance for "at the bottleneck" (predicted workloads within 1e-9 of the largest). */
const TIE_TOLERANCE = 1e-9;

/** Number of operations whose predicted workload equals the largest one (within TIE_TOLERANCE). */
function tiedBottleneckCount(c: Candidate): number {
  const w = c.evaluation.metrics.operations.map((o) => o.predictedWorkload).filter((x): x is number => x !== null);
  if (w.length === 0) return 0;
  const max = Math.max(...w);
  return w.filter((x) => x >= max * (1 - TIE_TOLERANCE)).length;
}

/** Split and support stations: each one is extra complexity on the floor. */
const fragmentCount = (c: Candidate): number => c.plan.stations.filter((s) => s.split !== null || s.support !== null).length;

/**
 * Lexicographic score of Maximum Output candidates (approved 2026-12-15):
 *  1. inside the manpower policy beats outside it (the final result must be
 *     inside it, so a move never leaves the policy for more output);
 *  2. higher predicted output — never traded for anything below;
 *  3. fewer people when both are inside the policy (an operator who adds no
 *     output is idle); when both are outside it, the headcount nearer the
 *     range (no layout is returned then, and the message's fix stays smallest);
 *  3b. fewer operations tied at the bottleneck (progress on a plateau);
 *  4. higher balance efficiency;
 *  5. fewer workstations, then fewer split / support stations.
 * Proximity is a hard filter (realize), so it is not scored here.
 */
function betterForMaxOutput(session: OptimizerSession, a: Candidate, b: Candidate): boolean {
  const pa = inPolicy(session, a);
  const pb = inPolicy(session, b);
  if (pa !== pb) return pa;
  if (predicted(a) > predicted(b) + IMPROVEMENT_EPSILON) return true;
  if (predicted(a) < predicted(b) - IMPROVEMENT_EPSILON) return false;
  const ka = a.evaluation.metrics.kpis;
  const kb = b.evaluation.metrics.kpis;
  if (ka.layoutPeople !== kb.layoutPeople) {
    if (pa) return ka.layoutPeople < kb.layoutPeople;
    const r = session.manpower;
    if (r) {
      const off = (n: number) => (n < r.min ? r.min - n : n > r.max ? n - r.max : 0);
      if (off(ka.layoutPeople) !== off(kb.layoutPeople)) return off(ka.layoutPeople) < off(kb.layoutPeople);
    }
  }
  // Tied bottlenecks: with two operations at the same highest workload,
  // relieving one does not raise output yet, but it is progress toward doing
  // so — without this the search stops on the plateau (polo case, 2026-12-15).
  const ta = tiedBottleneckCount(a);
  const tb = tiedBottleneckCount(b);
  if (ta !== tb) return ta < tb;
  const ba = ka.balanceEfficiencyPct ?? 0;
  const bb = kb.balanceEfficiencyPct ?? 0;
  if (Math.abs(ba - bb) > IMPROVEMENT_EPSILON) return ba > bb;
  if (a.plan.stations.length !== b.plan.stations.length) return a.plan.stations.length < b.plan.stations.length;
  return fragmentCount(a) < fragmentCount(b);
}

/** The original Max Output comparison (predicted output, then balance) — phase 1 of the local search. */
function betterForMaxOutputOriginal(a: Candidate, b: Candidate): boolean {
  if (predicted(a) > predicted(b) + IMPROVEMENT_EPSILON) return true;
  if (predicted(a) < predicted(b) - IMPROVEMENT_EPSILON) return false;
  return (a.evaluation.metrics.kpis.balanceEfficiencyPct ?? 0) > (b.evaluation.metrics.kpis.balanceEfficiencyPct ?? 0) + IMPROVEMENT_EPSILON;
}

type Move = { plan: StationPlan | null; decision: BuildDecision };

/**
 * Replace one parallel station of split operation `seq` by support minutes
 * from the lightest nearby stations (same machine, flow-order window,
 * proximity rule, standalone, not split / support). The donor keeps its own
 * work; its Assigned + Support stays ≤ Available (moveSupport's minutes).
 */
function moveSplitToSupport(session: OptimizerSession, p: StationPlan, seq: number): Move[] {
  if (session.input.useSupport === false) return [];
  const reduced = moveUnsplit(session, p, seq, Number.POSITIVE_INFINITY);
  if (!reduced) return [];
  const own = stationsOf(reduced, seq);
  const window = supportWindow(session.graph, reduced, seq);
  const donors = reduced.stations.map((_, i) => i)
    .filter((i) => !own.includes(i) && i >= window.lo && i <= window.hi && supportWithinProximity(own, i, session.rules.mergedWorkstationMaxGap))
    .sort((a, b) => (reduced.stations[a]?.load ?? 0) - (reduced.stations[b]?.load ?? 0) || a - b)
    .slice(0, RECLAIM_CANDIDATES);
  const out: Move[] = [];
  for (const donor of donors) {
    const plan = moveSupport(session, reduced, seq, donor);
    if (plan) out.push({ plan, decision: { kind: "support", seq, stationIndex: donor, detail: `one parallel station of seq ${seq} replaced by support minutes from WS${donor + 1}` } });
  }
  return out;
}

/** Moves that use one spare operator on the bottleneck operation `seq`. */
function spareOperatorMoves(session: OptimizerSession, p: StationPlan, seq: number): Move[] {
  const moves: Move[] = [];
  moves.push({ plan: moveExtraSplit(session, p, seq), decision: { kind: "extraSplit", seq, detail: "spare operator added to the bottleneck operation" } });
  // Isolate any other operation sharing the bottleneck station onto a spare operator.
  for (const i of stationsOf(p, seq)) {
    for (const t of (p.stations[i] as PlanStation).tasks) {
      if (t.seq === seq) continue;
      moves.push({ plan: moveIsolate(session, p, t.seq), decision: { kind: "extraSplit", seq: t.seq, detail: `moved off the bottleneck station WS${i + 1} onto a spare operator` } });
    }
  }
  p.units.forEach((u, ui) => {
    if (u.length > 1 && u.some((i) => p.stations[i]?.tasks.some((t) => t.seq === seq))) {
      moves.push({ plan: moveUnmerge(p, ui), decision: { kind: "merged", seq, detail: "unmerged to give the bottleneck its own operator" } });
    }
  });
  return moves;
}

// ── Reclaim moves: give an idle operator's work to neighbours ───────────────

/**
 * One parallel station fewer for a split operation (k → k − 1 stations), so
 * its operator is freed. Only when the new share stays within `cycle` (the
 * current standard bottleneck), so the standard bottleneck cannot rise.
 */
function moveUnsplit(session: OptimizerSession, p: StationPlan, seq: number, cycle: number): StationPlan | null {
  const task = session.graph.tasks.get(seq) as TaskInfo;
  const at = stationsOf(p, seq);
  const first = p.stations[at[0] as number];
  if (at.length < 2 || !first?.split || at.some((i) => p.stations[i]?.split?.seq !== seq || p.stations[i]?.support)) return null;
  const count = at.length - 1;
  if (task.smv / count > cycle + EPSILON) return null;
  let next = removeStation(p, at[at.length - 1] as number);
  stationsOf(next, seq).forEach((i, k) => {
    const st = next.stations[i] as PlanStation;
    st.tasks = [{ seq, share: 1 / count }];
    st.load = task.smv / count;
    st.split = count > 1 ? { seq, index: k + 1, count } : null;
  });
  next = clonePlan(next);
  return next;
}

/**
 * One operator for two units whose stations are close on the line (proximity
 * rule) and whose combined standard load stays within `cycle`. Support
 * stations never join a merged unit.
 */
function moveJoinUnits(session: OptimizerSession, p: StationPlan, a: number, b: number, cycle: number): StationPlan | null {
  const ua = p.units[a];
  const ub = p.units[b];
  if (!ua || !ub || a === b || !mergeableUnit(p, ua) || !mergeableUnit(p, ub)) return null;
  const merged = [...ua, ...ub].sort((x, y) => x - y);
  if (!unitWithinProximity(merged, session.rules.mergedWorkstationMaxGap)) return null;
  if (unitLoad(p, merged) > cycle + EPSILON) return null;
  if (!canStaffUnit(session, { ...p, units: [merged] }, merged)) return null;
  const next = clonePlan(p);
  next.units = [...p.units.filter((_, i) => i !== a && i !== b).map((u) => [...u]), merged];
  next.units.sort((x, y) => (x[0] ?? 0) - (y[0] ?? 0));
  return next;
}

/**
 * Candidate moves that free an operator without raising the standard
 * bottleneck: unsplit a split operation, join two light neighbouring units,
 * absorb a light single station into stations with spare cycle. Cheap filters
 * first; the lightest RECLAIM_CANDIDATES of each kind go to the engine.
 */
function reclaimMoves(session: OptimizerSession, best: Candidate): Move[] {
  const p = best.plan;
  // Cheap filter in the PLAN's own load model (share × SMV per station, summed
  // per unit): a move may not make any unit heavier than the plan's heaviest
  // unit. The engine pools split operations differently, so its bottleneck is
  // not comparable here; every candidate is scored by the engine afterwards.
  if (best.evaluation.metrics.kpis.bottleneckWorkload === null) return [];
  const cycle = Math.max(...p.units.map((u) => unitLoad(p, u)));
  const moves: Move[] = [];
  const splitSeqs = [...new Set(p.stations.flatMap((s) => (s.split ? [s.split.seq] : [])))]
    .sort((x, y) => stationsOf(p, y).length - stationsOf(p, x).length || x - y);
  for (const s of splitSeqs) {
    moves.push({ plan: moveUnsplit(session, p, s, cycle), decision: { kind: "shift", seq: s, detail: "one parallel station fewer for a split operation; its operator is freed" } });
  }
  const joins: { a: number; b: number; load: number }[] = [];
  for (let a = 0; a < p.units.length; a++) {
    for (let b = a + 1; b < p.units.length; b++) {
      const merged = [...(p.units[a] as number[]), ...(p.units[b] as number[])];
      if (!unitWithinProximity(merged, session.rules.mergedWorkstationMaxGap)) continue;
      const load = unitLoad(p, merged);
      if (load <= cycle + EPSILON) joins.push({ a, b, load });
    }
  }
  joins.sort((x, y) => x.load - y.load || x.a - y.a || x.b - y.b);
  for (const { a, b } of joins.slice(0, RECLAIM_CANDIDATES)) {
    const plan = moveJoinUnits(session, p, a, b, cycle);
    const ws = [...(p.units[a] as number[]), ...(p.units[b] as number[])].sort((x, y) => x - y);
    moves.push({ plan, decision: { kind: "merged", detail: `${ws.map((i) => `WS${i + 1}`).join("+")} given to one operator (neighbouring, light stations)` } });
  }
  // Support instead of a parallel station: one parallel station fewer for a
  // split operation, and a nearby same-machine station with spare time gives
  // it support minutes (calculated, as the v3 board's support workstation).
  for (const s of splitSeqs) {
    for (const r of moveSplitToSupport(session, p, s)) moves.push(r);
  }
  const singles = p.units.map((u, i) => ({ i, u })).filter(({ u }) => u.length === 1)
    .sort((x, y) => unitLoad(p, x.u) - unitLoad(p, y.u) || x.i - y.i).slice(0, RECLAIM_CANDIDATES);
  for (const { i, u } of singles) {
    moves.push({ plan: moveAbsorb(session, p, i, cycle, true), decision: { kind: "shift", stationIndex: u[0], detail: `WS${(u[0] ?? 0) + 1} absorbed into stations with spare cycle` } });
  }
  return moves;
}

function predictedBottleneckSeq(c: Candidate): number | null {
  let best: { seq: number; w: number } | null = null;
  for (const op of c.evaluation.metrics.operations) {
    if (op.predictedWorkload === null) continue;
    if (!best || op.predictedWorkload > best.w + EPSILON) best = { seq: op.seq, w: op.predictedWorkload };
  }
  return best?.seq ?? null;
}

/**
 * Local search in one of two phases:
 *  • phase 1 (extended = false): the original move set and comparison, so the
 *    original search is reproduced exactly for the original construction;
 *  • phase 2 (extended = true): adds far task moves and reclaiming idle
 *    operators, scored by the new lexicographic score. It accepts only
 *    strictly better candidates and never trades predicted output (inside the
 *    policy), so it never ends below its phase-1 start.
 */
function improveMaxOutput(
  session: OptimizerSession,
  start: Candidate,
  maxUnits: number,
  decisions: BuildDecision[],
  budget: number,
  extended: boolean,
): { best: Candidate; accepted: number } {
  const stopAt = Math.min(session.maxEvaluations, session.evaluations + budget);
  return localSearch(session, start, maxUnits, decisions, stopAt, extended);
}

function localSearch(
  session: OptimizerSession,
  start: Candidate,
  maxUnits: number,
  decisions: BuildDecision[],
  stopAt: number,
  extended: boolean,
): { best: Candidate; accepted: number } {
  let best = start;
  let accepted = 0;
  while (session.evaluations < stopAt) {
    const seq = predictedBottleneckSeq(best);
    if (seq === null) break;
    const p = best.plan;
    const moves: Move[] = [];
    if (p.units.length < maxUnits) moves.push(...spareOperatorMoves(session, p, seq));
    p.units.forEach((u, ui) => {
      if (u.length > 1 && u.some((i) => p.stations[i]?.tasks.some((t) => t.seq === seq))) {
        for (const r of moveRemerge(session, p, ui, REMERGE_CANDIDATES)) {
          moves.push({ plan: r.plan, decision: { kind: "merged", seq, detail: `bottleneck unit unmerged; ${r.merged.map((i) => `WS${i + 1}`).join("+")} merged instead` } });
        }
      }
    });
    for (const i of stationsOf(p, seq)) {
      const st = p.stations[i] as PlanStation;
      if (st.split) continue;
      for (const t of st.tasks) {
        // Neighbours first (the original move), then the lightest compatible
        // stations anywhere inside the task's flow-order window: a small task
        // on the bottleneck station can go to a lighter station further away
        // on the line (precedence kept; the engine re-checks it).
        const w = supportWindow(session.graph, p, t.seq);
        const task = session.graph.tasks.get(t.seq) as TaskInfo;
        const fits = (j: number) => {
          const d = p.stations[j] as PlanStation;
          return !d.split && !d.support && (task.isFree || d.machine === null || d.machine === task.mcType);
        };
        const far = !extended ? [] : p.stations.map((_, j) => j)
          .filter((j) => j !== i && Math.abs(j - i) > 1 && j >= w.lo && j <= w.hi && fits(j))
          .sort((a, b) => unitLoad(p, p.units[unitIndexOf(p, a)] ?? [a]) - unitLoad(p, p.units[unitIndexOf(p, b)] ?? [b]) || a - b)
          .slice(0, RECLAIM_CANDIDATES);
        for (const to of [i - 1, i + 1, ...far]) {
          moves.push({ plan: moveShift(session, p, t.seq, i, to), decision: { kind: "shift", seq: t.seq, stationIndex: to, detail: `moved from WS${i + 1} to WS${to + 1}` } });
        }
      }
    }
    // The 5 lightest stations among those where support keeps precedence
    // (phase 2 also tries the lightest ones close to the operation, which the
    // proximity rule requires and which the 5 lightest may not include).
    const window = supportWindow(session.graph, p, seq);
    const inWindow = p.stations.map((_, i) => i).filter((i) => i >= window.lo && i <= window.hi);
    const byLoad = (a: number, b: number) => (p.stations[a]?.load ?? 0) - (p.stations[b]?.load ?? 0);
    const donors = [...inWindow].sort(byLoad).slice(0, 5);
    if (extended) {
      const own = stationsOf(p, seq);
      const near = inWindow.filter((i) => !donors.includes(i) && supportWithinProximity(own, i, session.rules.mergedWorkstationMaxGap))
        .sort(byLoad).slice(0, RECLAIM_CANDIDATES);
      donors.push(...near);
    }
    for (const donor of donors) {
      moves.push({ plan: moveSupport(session, p, seq, donor), decision: { kind: "support", seq, stationIndex: donor, detail: `WS${donor + 1} supports the bottleneck` } });
    }

    // Typed via `as` so TypeScript does not narrow it to null (it is assigned inside `pick`).
    let winner = null as { c: Candidate; decision: BuildDecision } | null;
    const pick = (list: typeof moves) => {
      for (const m of list) {
        if (!m.plan || session.evaluations >= stopAt) continue;
        if (m.plan.units.length > maxUnits) continue;
        const c = realize(session, m.plan);
        if (!c || !c.evaluation.feasible) continue;
        const better = extended ? betterForMaxOutput(session, c, winner?.c ?? best) : betterForMaxOutputOriginal(c, winner?.c ?? best);
        if (better) winner = { c, decision: m.decision };
      }
    };
    pick(moves);
    // Fallback when no local move helps: regroup the stations among the same
    // operators (who works which stations) — costlier, so only when stuck.
    if (!winner) {
      const regrouped = regroupUnits(session, p);
      if (regrouped) pick([{ plan: regrouped, decision: { kind: "merged", seq, detail: "stations regrouped among the same operators to relieve the predicted bottleneck" } }]);
    }
    // Still stuck: free an idle operator (same predicted output, fewer people).
    // The next round can give that operator to the bottleneck (extra split /
    // isolate), or the layout keeps the smaller headcount within the policy.
    if (!winner && extended) {
      const reclaims = reclaimMoves(session, best);
      pick(reclaims);
      // A tight manpower policy may forbid one person fewer even for a moment,
      // so also score "free an operator AND give them to the bottleneck" as a
      // single move (same headcount; predicted output decides).
      if (!winner) {
        const compound: Move[] = [];
        for (const r of reclaims) {
          if (!r.plan) continue;
          for (const m of spareOperatorMoves(session, r.plan, seq)) {
            compound.push({ plan: m.plan, decision: { ...m.decision, detail: `${r.decision.detail ?? ""}; then ${m.decision.detail ?? ""}` } });
          }
        }
        pick(compound);
      }
    }
    if (!winner) break;
    best = winner.c;
    accepted += 1;
    decisions.push(winner.decision);
  }
  return { best, accepted };
}

// ── Alternatives ────────────────────────────────────────────────────────────

function infeasible(objective: OptimizationObjective, reason: string, session?: OptimizerSession, status: "infeasible" | "notRun" = "infeasible"): LayoutAlternative {
  return {
    objective, label: OBJECTIVE_LABELS[objective], status, reason,
    plan: null, assignment: null, layout: null, evaluation: null,
    optimality: { method: "—", provenOptimal: false, outputUpperBound: null, manpowerLowerBound: null, note: reason },
    skillFit: null, machineUtilizationPct: null, explanations: [], decisions: [],
    stats: { evaluations: session?.evaluations ?? 0, movesAccepted: 0 },
  };
}

function finish(
  session: OptimizerSession,
  objective: OptimizationObjective,
  c: Candidate,
  decisions: BuildDecision[],
  optimality: LayoutAlternative["optimality"],
  accepted: number,
): LayoutAlternative {
  // Final guard: a generated layout must never break a hard constraint.
  if (!c.evaluation.feasible) return infeasible(objective, "Internal guard: candidate is not feasible.", session);
  // Manpower policy guard: the result is re-evaluated with the policy (the
  // document's own context). Outside the range it is reported, never adjusted.
  const evaluation = evaluateLayout(c.layout, session.finalContext);
  if (!evaluation.feasible) {
    const policy = evaluation.constraints.warnings.find((w) => w.code === "MANPOWER_BELOW_POLICY" || w.code === "MANPOWER_ABOVE_POLICY");
    const r = session.manpower;
    if (policy?.code === "MANPOWER_BELOW_POLICY" && r) {
      // The best layout cannot use as many people as the policy requires.
      const people = evaluation.metrics.kpis.layoutPeople;
      const limit = limitingMachine(session, evaluation);
      return infeasible(objective,
        `Planned MP ${r.plannedMP} ± ${tolerancePctText(r.tolerance)} needs at least ${r.min} people, but this line can use only ${people}: ` +
        `${noMoreOutput(limit)}.${belowMinimumFixes(people, r, limit)} No operator was added to make it fit.`, session);
    }
    return infeasible(objective, policy
      ? `Outside the manpower policy: ${policy.message} No operator was added or removed to make it fit.`
      : "Internal guard: candidate is not feasible.", session);
  }
  const alt: LayoutAlternative = {
    objective, label: OBJECTIVE_LABELS[objective], status: "ok", reason: null,
    plan: c.plan, assignment: c.assignment.assignment, layout: c.layout, evaluation,
    optimality,
    skillFit: skillFitSummary(session.input, session.rules, c.layout, evaluation),
    machineUtilizationPct: machineUtilizationPct(session.input, evaluation),
    explanations: [], decisions,
    stats: { evaluations: session.evaluations, movesAccepted: accepted },
  };
  alt.explanations = explainAlternative(session, alt);
  return alt;
}

/** " Manpower policy: 19–21 people (Planned MP 20 ± 5 %); this layout needs 21." — empty without a range. */
function policyNote(session: OptimizerSession, c: Candidate): string {
  const r = session.manpower;
  return r === null ? "" : ` Manpower policy: ${describeManpowerRange(r)}; this layout needs ${c.evaluation.metrics.kpis.layoutPeople}.`;
}

// ── Failure messages: name the real cause and the fix (display text only) ──

/**
 * The machine type that stops more operators from adding output: a bottleneck
 * operation's machine whose every unit on the line is already in use. Null
 * when no machine type is exhausted there (then skill / operators limit it).
 */
function limitingMachine(session: OptimizerSession, evaluation: LayoutEvaluation): { mcType: string; text: string } | null {
  const b = evaluation.metrics.kpis.predictedBottleneckWorkload;
  if (b === null) return null;
  const owned = new Map(Object.entries(session.input.machineInventory).map(([mc, n]) => [normalizeMcType(mc), n]));
  const used = new Map(Object.entries(evaluation.constraints.machinesUsed).map(([mc, n]) => [normalizeMcType(mc), n]));
  for (const op of evaluation.metrics.operations) {
    if (op.predictedWorkload === null || Math.abs(op.predictedWorkload - b) > EPSILON) continue;
    const task = session.graph.tasks.get(op.seq);
    if (!task || task.isFree) continue;
    const mc = normalizeMcType(task.mcType);
    const have = owned.get(mc);
    if (have !== undefined && (used.get(mc) ?? 0) >= have) {
      const which = have === 1 ? `the only ${mc} machine is` : `all ${have} ${mc} machines are`;
      return { mcType: mc, text: `${which} in use at the bottleneck "${task.operation}"` };
    }
  }
  return null;
}

/** "(all 3 DNLS machines are in use …)" or a plain reason when no machine type is exhausted. */
const noMoreOutput = (limit: { text: string } | null): string =>
  `more operators add no output${limit ? ` (${limit.text})` : " with these machines and operators"}`;

/**
 * Ways to let a headcount of `people` fit a range that starts above it: the
 * largest lower Planned MP whose range holds it, the smallest whole-percent
 * allowance (≤ 50 %) that reaches it, and more of the limiting machine.
 */
function belowMinimumFixes(people: number, r: ManpowerRange, limit: { mcType: string } | null): string {
  const fixes: string[] = [];
  for (let p = r.plannedMP - 1; p >= 1; p--) {
    const x = manpowerRange(p, r.tolerance);
    if (x && x.min <= people && people <= x.max) {
      fixes.push(`lower Planned MP to ${p} (allowed ${x.min === x.max ? x.min : `${x.min}–${x.max}`})`);
      break;
    }
  }
  for (let pct = Math.ceil(r.tolerance * 100 - EPSILON); pct <= 50; pct++) {
    const x = manpowerRange(r.plannedMP, pct / 100);
    if (x && x.min <= people) {
      if (pct / 100 > r.tolerance + EPSILON) fixes.push(`raise the Manpower allowance to ${pct} %`);
      break;
    }
  }
  if (limit) fixes.push(`add ${limit.mcType} machines`);
  if (fixes.length === 0) return "";
  const text = fixes.length === 1 ? fixes[0]! : `${fixes.slice(0, -1).join(", ")} or ${fixes[fixes.length - 1]}`;
  return ` To fix it: ${text}.`;
}

/** Why no headcount can be checked: Planned MP or the tolerance is invalid. */
const NO_MANPOWER_RANGE =
  "Planned MP must be a whole number of at least 1 and the manpower tolerance between 0 and 0.5, so the manpower policy range can be set.";

/** The policy range, or the reason the objective cannot run within it (present operators below the minimum). */
function policyRange(session: OptimizerSession): ManpowerRange | { reason: string } {
  const range = session.manpower;
  if (range === null) return { reason: NO_MANPOWER_RANGE };
  const present = session.input.operators.filter((o) => o.present).length;
  if (present < range.min) {
    return { reason: `Infeasible under the current manpower policy: only ${present} operators are present, but the policy needs at least ${range.min} (allowed ${describeManpowerRange(range)}). No operator was added to make it fit.` };
  }
  return range;
}

const inPolicy = (session: OptimizerSession, c: Candidate): boolean =>
  session.manpower === null || manpowerStatus(c.evaluation.metrics.kpis.layoutPeople, session.manpower) === "within";

/**
 * Maximum Production Output. Planned MP is the reference: it may use up to the
 * manpower policy maximum (⌊Planned MP × (1 + tolerance)⌋, capped by present
 * operators), never more; a result below the policy minimum is reported, not padded.
 */
export function optimizeMaxOutput(input: OptimizerInput): LayoutAlternative {
  const objective: OptimizationObjective = "maxOutput";
  const session = createSession(input);
  if ("reason" in session) return infeasible(objective, session.reason);
  const range = policyRange(session);
  if ("reason" in range) return infeasible(objective, range.reason, session);
  const present = input.operators.filter((o) => o.present).length;
  return maxOutputSearch(session, objective, Math.min(range.max, present));
}

/**
 * Maximum Output with at most exactly `operators` operators (no policy
 * widening). Minimum Manpower uses it for each N it tries.
 */
export function optimizeMaxOutputWithOperators(input: OptimizerInput, operators: number): LayoutAlternative {
  const objective: OptimizationObjective = "maxOutput";
  const session = createSession(input);
  if ("reason" in session) return infeasible(objective, session.reason);
  return maxOutputSearch(session, objective, operators);
}

function maxOutputSearch(session: OptimizerSession, objective: OptimizationObjective, n: number): LayoutAlternative {
  if (!(n >= 1)) return infeasible(objective, "Planned MP must be at least 1 and operators must be present.", session);

  const smv = session.graph.styleSmv;
  type Start = { candidate: Candidate; decisions: BuildDecision[] };
  type Construction = { split: SplitMode; relocate: boolean };
  const max = session.maxEvaluations;
  // Binary search on the standard cycle for one construction: the smallest
  // cycle whose construction needs at most n operators. `capped` stops it at
  // the evaluation budget (the original construction is never capped, as before).
  const cycleSearch = (mode: Construction, capped: boolean): { best: Start; hi: number } | { reason: string } => {
    let lo = smv / n;
    let hi = smv;
    let best = attemptAtCycle(session, hi, n, mode.split, mode.relocate);
    if ("reason" in best) return best;
    for (let i = 0; i < CYCLE_SEARCH_ITERATIONS && hi - lo > EPSILON; i++) {
      if (capped && session.evaluations >= max) break;
      const mid = (lo + hi) / 2;
      const attempt = attemptAtCycle(session, mid, n, mode.split, mode.relocate);
      if ("candidate" in attempt) {
        hi = mid;
        best = attempt;
      } else {
        lo = mid;
      }
    }
    return { best, hi };
  };
  // Multi-start: the search minimises the STANDARD cycle, but the objective is
  // PREDICTED output (operators differ). Slightly larger cycles can merge or
  // split differently and suit the available operators better, so a few are
  // tried and each is improved by local search; the best feasible result wins.
  const startsOf = (mode: Construction, result: { best: Start; hi: number }, capped: boolean): Start[] => {
    const out: Start[] = [result.best];
    for (let i = 1; i <= MULTI_START_STEPS; i++) {
      if (capped && session.evaluations >= max) break;
      const attempt = attemptAtCycle(session, result.hi * (1 + MULTI_START_STEP * i), n, mode.split, mode.relocate);
      if ("candidate" in attempt) out.push(attempt);
    }
    return out;
  };
  const phase1 = (starts: Start[], cap: number): { c: Candidate; log: BuildDecision[]; accepted: number }[] => {
    const budget = Math.max(0, Math.floor((cap - session.evaluations) / Math.max(1, starts.length)));
    return starts.map((start) => {
      const log = [...start.decisions];
      const r = improveMaxOutput(session, start.candidate, n, log, budget, false);
      return { c: r.best, log, accepted: r.accepted };
    });
  };

  // 1) The original method, with the original share of the budget
  //    (LEGACY_BUDGET_SHARE of the default = the former default), so its
  //    result is reproduced exactly: equal splits, no relocation, original
  //    moves and comparison.
  const original: Construction = { split: "equal", relocate: false };
  const first = cycleSearch(original, false);
  if ("reason" in first) return infeasible(objective, `No feasible layout with ${n} operators: ${first.reason}`, session);
  const originalStarts = startsOf(original, first, false);
  // A budget too small for even the original search (tests, tiny caps): the
  // original method gets all of it and nothing else runs — the former behaviour.
  const share = Math.floor(max * LEGACY_BUDGET_SHARE);
  const originalCap = session.evaluations >= share ? max : share;
  const results = phase1(originalStarts, originalCap);

  // 2) New constructions with the remaining budget: uneven "fill" splits whose
  //    small remainder can share a neighbouring operator, and — when the
  //    proximity rule is on — light stations moved next to their partner.
  const extra: Construction[] = proximityRuleActive(session.rules.mergedWorkstationMaxGap)
    ? [{ split: "equal", relocate: true }, { split: "fill", relocate: true }]
    : [{ split: "fill", relocate: false }];
  const extraStarts: Start[] = [];
  for (const mode of extra) {
    if (session.evaluations >= max) break;
    const r = cycleSearch(mode, true);
    if ("best" in r) extraStarts.push(...startsOf(mode, r, true));
  }
  // Half of what is left improves the new starts; the rest is for phase 2.
  results.push(...phase1(extraStarts, session.evaluations + Math.floor((max - session.evaluations) / 2)));

  // 3) Phase 2 (extended moves, new score) on the best few phase-1 results.
  results.sort((a, b) => (betterForMaxOutput(session, a.c, b.c) ? -1 : betterForMaxOutput(session, b.c, a.c) ? 1 : 0));
  const top = results.slice(0, PHASE2_STARTS);
  const budget2 = Math.max(0, Math.floor((max - session.evaluations) / Math.max(1, top.length)));
  let improved: Candidate | null = null;
  let decisions: BuildDecision[] = [];
  let accepted = 0;
  for (const r of results) {
    const log = r.log;
    let c = r.c;
    let acc = r.accepted;
    if (top.includes(r)) {
      const second = improveMaxOutput(session, r.c, n, log, budget2, true);
      c = second.best;
      acc += second.accepted;
    }
    // A result within the manpower policy beats one outside it (choosing
    // among results, never changing one); then the score decides.
    if (!improved || betterForMaxOutput(session, c, improved)) {
      improved = c;
      decisions = log;
      accepted = acc;
    }
  }
  if (!improved) return infeasible(objective, "No feasible layout found.", session);
  // The objective is PREDICTED output, so the badge is judged against a bound on predicted output.
  const upper = predictedOutputUpperBound(session, n);
  const predictedOut = improved.evaluation.metrics.kpis.predictedOutput;
  const proven = upper !== null && predictedOut !== null && predictedOut >= upper - TARGET_TOLERANCE;
  const summary = upper === null
    ? "Estimated best output (no ceiling: an operation has no qualified operator)."
    : proven
      ? `Proven best: reaches the ${upper.toFixed(2)} pcs/hr ceiling for ${n} operators.`
      : `Estimated best output. Ceiling for ${n} operators: ${upper.toFixed(2)} pcs/hr.`;
  return finish(session, objective, improved, decisions, {
    summary,
    method: "Estimated: RPW station construction + binary search on cycle + greedy merging + exact bottleneck operator assignment + best-improvement local search (incl. regrouping stations among operators).",
    provenOptimal: proven,
    outputUpperBound: upper,
    manpowerLowerBound: null,
    note: upper === null
      ? "No predicted-output bound: an operation has no qualified, present operator. Not proven optimal."
      : `Predicted output ${predictedOut === null ? "—" : predictedOut.toFixed(2)} pcs/hr; it can never exceed ${upper.toFixed(2)} pcs/hr with ${n} operators ` +
        `(every operation at its fastest qualified operator, after NPT). ` +
        (proven ? "It reaches that bound: proven optimal." : "Not proven optimal unless it reaches that bound.") +
        ` Standard-pace potential output: ${((n * 60) / smv).toFixed(2)} pcs/hr (reference).` +
        policyNote(session, improved),
  }, accepted);
}

/**
 * Approved decision (2026-11-28): Minimum Manpower's target is achieved only when
 * the engine's PREDICTED output — actual operator performance and expected NPT —
 * is ≥ the target. Planned output (F25) alone never declares success.
 */
export function meetsTargetOutput(evaluation: LayoutEvaluation, target: number): boolean {
  const predicted = evaluation.metrics.kpis.predictedOutput;
  return evaluation.feasible && predicted !== null && predicted >= target - TARGET_TOLERANCE;
}

/**
 * Valid lower bound on operators for PREDICTED output ≥ target.
 * Every operation i must reach a rate of target ÷ (1 − NPT); with its fastest
 * qualified, present operator (performance p_max) that costs at least
 * SMV_i ÷ p_max minutes per piece, and the layout has at most 60 minutes per
 * operator per hour (minute rule). Hence
 *   N ≥ ⌈ target × Σ (SMV_i ÷ p_max(i)) ÷ (60 × (1 − NPT)) ⌉.
 * Returns null when some operation has no qualified, present operator.
 * (F5 assumes every operator works at Eff %, so it is not a valid bound for
 * predicted output when operators exceed that; it is reported for reference.)
 */
export function predictedManpowerLowerBound(session: OptimizerSession, target: number): number | null {
  const npt = nptFraction(session.input.settings.expectedNptPct);
  const work = predictedWorkContent(session);
  if (work === null) return null;
  return Math.ceil((target * work) / (60 * (1 - npt)) - EPSILON);
}

/**
 * Valid upper bound on PREDICTED output with N operators (the Max Output
 * objective). By the same argument as predictedManpowerLowerBound, output ×
 * Σ (SMV_i ÷ p_max(i)) ≤ 60 × N minutes, and predicted output carries (1 − NPT):
 *   predicted ≤ 60 × N × (1 − NPT) ÷ Σ (SMV_i ÷ p_max(i)).
 * Null when some operation has no qualified, present operator.
 */
export function predictedOutputUpperBound(session: OptimizerSession, operators: number): number | null {
  const work = predictedWorkContent(session);
  if (work === null || !(work > 0)) return null;
  return (60 * operators * (1 - nptFraction(session.input.settings.expectedNptPct))) / work;
}

/** Σ SMV_i ÷ p_max(i): minutes per piece if every operation ran at its fastest qualified, present operator. */
function predictedWorkContent(session: OptimizerSession): number | null {
  let work = 0;
  for (const task of session.graph.tasks.values()) {
    const unit = [0];
    const probe: StationPlan = { cycle: 1, stations: [{ machine: task.isFree ? null : task.mcType, tasks: [{ seq: task.seq, share: 1 }], load: task.smv, split: null, support: null }], units: [unit] };
    let best = 0;
    for (const op of session.input.operators) {
      if (rejectReason(session.ctx, probe, unit, op) !== null) continue;
      best = Math.max(best, session.ctx.performance(op.id, task.seq).performance);
    }
    if (!(best > 0)) return null;
    work += task.smv / best;
  }
  return work;
}

/** Message of a Minimum Manpower run without a target output (simplification Phase 3). */
export const MIN_MANPOWER_NEEDS_TARGET =
  "Not run: Minimum Manpower needs a required target output (pcs/hr). Enter one to find the fewest operators whose predicted output meets it.";

/**
 * Minimum Manpower whose PREDICTED output meets the REQUIRED target (approved
 * decision). Without a target output it is not run (status "notRun"): it no
 * longer borrows Maximum Output's predicted output as a target, which only
 * repeated the Maximum Output layout at several times the cost.
 */
export function optimizeMinManpower(input: OptimizerInput): LayoutAlternative {
  const objective: OptimizationObjective = "minManpower";
  const target = input.settings.targetOutputPerHour;
  if (target === null) return infeasible(objective, MIN_MANPOWER_NEEDS_TARGET, undefined, "notRun");
  const session = createSession(input);
  if ("reason" in session) return infeasible(objective, session.reason);
  const range = policyRange(session);
  if ("reason" in range) return infeasible(objective, range.reason, session);
  const effPct = input.settings.targetEfficiencyPct;
  if (!(target > 0)) return infeasible(objective, "The target output must be greater than 0.", session);
  if (!(effPct > 0 && effPct <= PERCENT)) return infeasible(objective, "Target efficiency must be between 0 and 100 %.", session);

  const meets = (c: Candidate) => meetsTargetOutput(c.evaluation, target);
  // Manpower policy: never below the minimum (nor above the maximum) — Planned MP is the reference.
  const within = (c: Candidate) => inPolicy(session, c);
  const lb = predictedManpowerLowerBound(session, target);
  const f5 = minimumManpower(session.graph.styleSmv, target, effPct);
  if (lb === null) return infeasible(objective, `Target ${target.toFixed(2)} pcs/hr is not achievable: at least one operation has no qualified, present operator.`, session);
  const npt = nptFraction(input.settings.expectedNptPct);
  // Standard-pace cycle that would give the target at 100 % performance after NPT.
  const cycle = (60 * (1 - npt)) / target;

  // 1) Direct construction at that cycle with maximal merging.
  const attempt = attemptAtCycle(session, cycle, null);
  let best: Candidate | null = "candidate" in attempt && meets(attempt.candidate) && within(attempt.candidate) ? attempt.candidate : null;
  let decisions: BuildDecision[] = best && "candidate" in attempt ? [...attempt.decisions] : [];
  let accepted = 0;
  let method = "RPW construction at the standard cycle for the target + maximal merging + exact bottleneck assignment + absorb local search";
  // Best predicted output seen WITHIN the policy (reported when the target is not met).
  let bestSeen: { predicted: number; operators: number } | null = null;
  if ("candidate" in attempt && within(attempt.candidate)) {
    bestSeen = { predicted: attempt.candidate.evaluation.metrics.kpis.predictedOutput ?? 0, operators: attempt.candidate.evaluation.metrics.kpis.layoutMP };
  }

  // 2) SALBP-1 via repeated SALBP-2: Max Output (which maximises PREDICTED output)
  //    for N = lower bound, +1, … — the first N whose predicted output meets the
  //    target. Stops when extra operators are no longer used (saturation).
  //    N runs only over the manpower policy range; Planned MP stays the reference
  //    (it is not rewritten to N), so the result carries the document's Planned MP.
  const present = input.operators.filter((o) => o.present).length;
  const top = Math.min(range.max, present);
  const first = Math.max(1, lb, range.min);
  const upper = best ? Math.min(top, best.evaluation.metrics.kpis.layoutMP - 1) : top;
  for (let n = first; n <= upper; n++) {
    const alt = optimizeMaxOutputWithOperators({ ...input, maxEvaluations: MIN_MANPOWER_STEP_EVALUATIONS }, n);
    session.evaluations += alt.stats.evaluations;
    if (alt.status !== "ok" || !alt.plan || !alt.assignment || !alt.layout || !alt.evaluation) continue;
    const predictedHere = alt.evaluation.metrics.kpis.predictedOutput ?? 0;
    if (!bestSeen || predictedHere > bestSeen.predicted) bestSeen = { predicted: predictedHere, operators: alt.evaluation.metrics.kpis.layoutMP };
    if (meetsTargetOutput(alt.evaluation, target)) {
      best = { plan: alt.plan, assignment: { assignment: alt.assignment, maxCycle: 0, minMargin: 0 }, layout: alt.layout, evaluation: alt.evaluation };
      decisions = [...alt.decisions];
      accepted = alt.stats.movesAccepted;
      method = `Maximum Output search repeated for N = ${first}…${n} operators (SALBP-1 via SALBP-2, within the manpower policy); the first N whose predicted output meets the target is used`;
      break;
    }
    if (alt.evaluation.metrics.kpis.layoutMP < n - EPSILON) break; // more operators would not be used
  }
  if (!best) {
    // Name the real cause (display only; the search above is unchanged): the
    // line's own limit, people above the policy maximum, or below its minimum.
    // Two extra Maximum Output searches WITHOUT the policy measure the line.
    const unbounded = { ...input, rules: { ...input.rules, manpowerTolerance: undefined }, maxEvaluations: MIN_MANPOWER_STEP_EVALUATIONS };
    const measure = (n: number): LayoutAlternative | null => {
      if (n < 1) return null;
      const a = optimizeMaxOutputWithOperators(unbounded, n);
      session.evaluations += a.stats.evaluations;
      return a.status === "ok" && a.evaluation ? a : null;
    };
    const atTop = measure(top);
    const atAll = present > top ? measure(present) : atTop;
    const out = (a: LayoutAlternative | null) => a?.evaluation?.metrics.kpis.predictedOutput ?? null;
    const people = (a: LayoutAlternative) => a.evaluation?.metrics.kpis.layoutPeople ?? 0;
    const reaches = (a: LayoutAlternative | null) => a !== null && out(a) !== null && (out(a) as number) >= target - TARGET_TOLERANCE;
    const allowed = `allowed ${describeManpowerRange(range)}`;
    const t = `Target ${target.toFixed(2)} pcs/hr`;
    let reason: string;
    if (atAll && !reaches(atAll)) {
      // 1) The line itself cannot reach the target, whatever the headcount.
      const limit = limitingMachine(session, atAll.evaluation as LayoutEvaluation);
      const best = Math.floor((out(atAll) as number) * 100) / 100;
      reason = `${t} is above what this line can produce: the best layout reaches ${best.toFixed(2)} pcs/hr with ${people(atAll)} people, ` +
        `and ${noMoreOutput(limit)}. To fix it: lower the target to ${best.toFixed(2)} pcs/hr or less${limit ? `, or add ${limit.mcType} machines` : ""}. ` +
        `This is not caused by the manpower policy (${allowed}).`;
    } else if (atTop && reaches(atTop) && people(atTop) < range.min) {
      // 2) The line meets the target, but with fewer people than the policy minimum.
      const limit = limitingMachine(session, atTop.evaluation as LayoutEvaluation);
      reason = `${t} is infeasible under the current manpower policy (${allowed}): this line meets it with ${people(atTop)} people, ` +
        `fewer than the policy minimum ${range.min}, because ${noMoreOutput(limit)}.${belowMinimumFixes(people(atTop), range, limit)} No operator was added to make it fit.`;
    } else if (atAll && reaches(atAll)) {
      // 3) More operators than the policy maximum (or than are present) are needed.
      const fewer = top < range.max ? ` Only ${present} operators are present.` : "";
      const bound = lb > top ? ` Even with every operation at its fastest qualified operator it needs at least ${lb} operators.` : "";
      const seen = bestSeen ? ` Best within the policy: ${bestSeen.predicted.toFixed(2)} pcs/hr with ${bestSeen.operators} operators.` : "";
      reason = `${t} is infeasible under the current manpower policy (${allowed}): it needs more operators than the policy allows.${bound}${seen}${fewer} ` +
        "To fix it: raise Planned MP or the Manpower allowance. Manpower was not increased beyond the policy to reach it.";
    } else {
      const seen = bestSeen
        ? ` Best predicted output within the policy: ${bestSeen.predicted.toFixed(2)} pcs/hr with ${bestSeen.operators} operators.`
        : " No feasible layout was found within the policy range.";
      reason = `${t} is infeasible under the current manpower policy (${allowed}).${seen} Manpower was not increased beyond the policy to reach it.`;
    }
    return infeasible(objective, reason, session);
  }

  let improved = true;
  while (improved && session.evaluations < session.maxEvaluations) {
    improved = false;
    const current: Candidate = best;
    const order = current.plan.units.map((u, i) => ({ i, load: u.reduce((s, x) => s + (current.plan.stations[x]?.load ?? 0), 0) })).sort((a, b) => a.load - b.load);
    for (const { i } of order) {
      const plan = moveAbsorb(session, current.plan, i, cycle);
      if (!plan) continue;
      const c = realize(session, plan);
      if (c && c.evaluation.feasible && meets(c) && within(c) && c.evaluation.metrics.kpis.layoutMP < current.evaluation.metrics.kpis.layoutMP - EPSILON) {
        best = c;
        accepted += 1;
        decisions.push({ kind: "shift", detail: "absorbed a light station into stations with spare cycle" });
        improved = true;
        break;
      }
    }
  }
  const used = best.evaluation.metrics.kpis.layoutMP;
  const predictedOut = best.evaluation.metrics.kpis.predictedOutput ?? 0;
  // Fewest operators allowed: the predicted-output lower bound, but never below the policy minimum.
  const floorN = Math.max(lb, range.min);
  const proven = Math.abs(used - floorN) <= EPSILON;
  const summary = proven
    ? (floorN > lb
      ? `${used} operators = the manpower policy minimum (the target alone needs at least ${lb}).`
      : `${used} operators = proven minimum for the target.`)
    : `${used} operators; at least ${floorN} needed (gap ${used - floorN}).`;
  return finish(session, objective, best, decisions, {
    summary,
    method: `Estimated: ${method}.`,
    provenOptimal: proven,
    outputUpperBound: null,
    manpowerLowerBound: lb,
    note: `Predicted output ${predictedOut.toFixed(2)} ≥ target ${target.toFixed(2)} pcs/hr. ` +
      (proven
        ? (floorN > lb
          ? `Uses ${used} operators = the manpower policy minimum: proven minimum within the policy.`
          : `Uses ${used} operators = predicted-output lower bound (${lb}): proven minimum.`)
        : `Uses ${used} operators; predicted-output lower bound is ${lb} and the policy minimum ${range.min}, so the fewest allowed is ${floorN} (gap ${used - floorN}). Not proven minimal.`) +
      ` Manpower policy: ${describeManpowerRange(range)}.` +
      (lb < range.min ? ` Without the policy the target might be met with fewer operators (predicted-output lower bound ${lb}); the policy minimum ${range.min} applies.` : "") +
      ` Minimum MP at ${effPct} % efficiency = ${f5 ?? "—"} (reference only; not a valid bound when operators exceed that efficiency).`,
  }, accepted);
}

/** Best Skill Fit: Max-Output station plan, safest operators within the allowed output loss. */
export function optimizeBestSkillFit(input: OptimizerInput, reference: LayoutAlternative): LayoutAlternative {
  const objective: OptimizationObjective = "bestSkillFit";
  const session = createSession(input);
  if ("reason" in session) return infeasible(objective, session.reason);
  if (reference.status !== "ok" || !reference.plan || !reference.evaluation || !reference.assignment) {
    return infeasible(objective,
      "Not available: Best Skill Fit re-assigns operators on the Maximum Output layout, and Maximum Output has no feasible result. Fix the cause shown on the Maximum Output card.",
      session);
  }
  const refOutput = reference.evaluation.metrics.kpis.predictedOutput ?? 0;
  const loss = session.rules.bestFitAllowedOutputLoss;
  const floor = (1 - loss) * refOutput;
  const npt = nptFraction(input.settings.expectedNptPct);
  const cycleBound = floor > 0 ? (60 * (1 - npt)) / floor : Number.POSITIVE_INFINITY;

  const refCandidate = realize(session, reference.plan, bottleneckAssignment(session.ctx, reference.plan));
  const safer = maximinAssignment(session.ctx, reference.plan, cycleBound);
  const saferCandidate = safer ? realize(session, reference.plan, safer) : null;
  const ok = (c: Candidate | null): c is Candidate =>
    c !== null && c.evaluation.feasible && (c.evaluation.metrics.kpis.predictedOutput ?? 0) >= floor - 1e-9;

  const margin = (c: Candidate) => skillFitSummary(input, session.rules, c.layout, c.evaluation).minSkillMargin ?? Number.POSITIVE_INFINITY;
  let chosen: Candidate | null = null;
  let note: string;
  let summary: string;
  const keepPct = (100 * (1 - loss)).toFixed(0);
  // The safer assignment is taken only when it is really safer (larger smallest
  // margin), or equally safe without losing output. On a tie that would cost
  // output, Maximum Output's assignment is kept: output is never given up for
  // no gain in safety.
  const output = (c: Candidate) => c.evaluation.metrics.kpis.predictedOutput ?? 0;
  const saferWins = (s: Candidate, r: Candidate) =>
    margin(s) > margin(r) + EPSILON ||
    (Math.abs(margin(s) - margin(r)) <= EPSILON && output(s) >= output(r) - IMPROVEMENT_EPSILON);
  if (ok(saferCandidate) && (!ok(refCandidate) || saferWins(saferCandidate, refCandidate))) {
    chosen = saferCandidate;
    note = `Maximised the smallest skill margin with predicted output ≥ ${keepPct} % of Maximum Output (${floor.toFixed(2)} pcs/hr).`;
    summary = `Safest operators on Maximum Output's plan, keeping output ≥ ${keepPct} % of it (${floor.toFixed(2)} pcs/hr).`;
  } else if (ok(refCandidate)) {
    chosen = refCandidate;
    note = "No operator assignment with a larger smallest skill margin exists within the allowed output loss; the Maximum Output assignment is kept, so no output is lost.";
    summary = "Maximum Output's operators kept: no safer assignment exists, so no output is lost.";
  } else {
    return infeasible(objective, "No feasible assignment within the allowed output loss.", session);
  }
  return finish(session, objective, chosen, [...reference.decisions], {
    summary,
    method: "Exact maximin operator assignment (largest smallest skill margin) on the Maximum Output station plan, under a predicted-output floor.",
    provenOptimal: false,
    outputUpperBound: null,
    manpowerLowerBound: null,
    note: `${note} The assignment is exact for this station plan; the station plan itself is estimated. ` +
      "It keeps Maximum Output's station plan and headcount, so the manpower policy is never traded for skill margin." +
      policyNote(session, chosen),
  }, 0);
}

/** All three alternatives, generated in dependency order. */
export function generateAlternatives(input: OptimizerInput): LayoutAlternative[] {
  const maxOutput = optimizeMaxOutput(input);
  const minManpower = optimizeMinManpower(input);
  const bestFit = optimizeBestSkillFit(input, maxOutput);
  return [maxOutput, minManpower, bestFit];
}
