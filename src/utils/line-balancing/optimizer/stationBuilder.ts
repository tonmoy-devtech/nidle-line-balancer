// ─── Station construction for a target cycle C ──────────────────────────────
// Heuristic: station-oriented Ranked Positional Weight (as used for SALBP).
// Stations are opened in flow order, so every operation is placed on a station
// at or after all of its predecessors — precedence holds by construction.
// NOT globally optimal; see docs/phase-3.
import { EPSILON } from "../lineBalancingConstants.ts";
import type { BuildDecision, PlanStation, ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { TaskGraph, TaskInfo } from "./taskGraph.ts";

export type BuildResult =
  | { ok: true; stations: PlanStation[]; decisions: BuildDecision[] }
  | { ok: false; reason: string };

const byRpw = (a: TaskInfo, b: TaskInfo): number => b.rpw - a.rpw || a.seq - b.seq;

export function stationPartCount(tasks: readonly TaskInfo[]): number {
  return new Set(tasks.map((t) => t.part).filter((p) => p !== "")).size;
}

export function buildStations(
  graph: TaskGraph,
  cycle: number,
  rules: ProvisionalRules,
  inventory: Readonly<Record<string, number>>,
): BuildResult {
  if (!(cycle > 0)) return { ok: false, reason: "Cycle must be greater than 0." };
  if (!graph.order) return { ok: false, reason: "Operation dependencies form a cycle." };

  const stations: PlanStation[] = [];
  const stationTasks: TaskInfo[][] = [];
  const decisions: BuildDecision[] = [];
  const machinesUsed: Record<string, number> = {};
  const placed = new Set<number>();
  const remaining = new Set(graph.tasks.keys());
  let current: number | null = null; // index of the open station

  const useMachine = (mc: string, n: number): boolean => {
    if ((machinesUsed[mc] ?? 0) + n > (inventory[mc] ?? 0)) return false;
    machinesUsed[mc] = (machinesUsed[mc] ?? 0) + n;
    return true;
  };
  const ready = (): TaskInfo[] =>
    [...remaining].map((s) => graph.tasks.get(s) as TaskInfo).filter((t) => t.preds.every((p) => placed.has(p))).sort(byRpw);

  while (remaining.size > 0) {
    const candidates = ready();
    if (candidates.length === 0) return { ok: false, reason: "No operation is ready (dependency problem)." };

    if (current !== null) {
      const st = stations[current] as PlanStation;
      const list = stationTasks[current] as TaskInfo[];
      const fit = candidates.find((t) =>
        t.smv <= cycle + EPSILON &&
        st.load + t.smv <= cycle + EPSILON &&
        (t.isFree || st.machine === null || st.machine === t.mcType) &&
        list.length + 1 <= rules.maxOperationsPerWorkstation &&
        stationPartCount([...list, t]) <= rules.maxPartsPerWorkstation &&
        (t.isFree || st.machine !== null || useMachineCheck(t.mcType)));
      if (fit) {
        if (!fit.isFree && st.machine === null) {
          useMachine(fit.mcType, 1);
          st.machine = fit.mcType;
        }
        st.tasks.push({ seq: fit.seq, share: 1 });
        st.load += fit.smv;
        list.push(fit);
        placed.add(fit.seq);
        remaining.delete(fit.seq);
        decisions.push({ kind: "joined", seq: fit.seq, stationIndex: current, rpw: fit.rpw,
          rank: candidates.indexOf(fit) + 1, candidates: candidates.length, loadAfter: st.load, cycle });
        continue;
      }
    }

    current = null;

    const pick = candidates[0] as TaskInfo;
    if (pick.smv > cycle + EPSILON) {
      const count = Math.ceil(pick.smv / cycle - EPSILON);
      if (!pick.isFree && !useMachine(pick.mcType, count)) {
        return { ok: false, reason: `Not enough ${pick.mcType} machines to split seq ${pick.seq} into ${count} stations.` };
      }
      for (let i = 0; i < count; i++) {
        stations.push({ machine: pick.isFree ? null : pick.mcType, tasks: [{ seq: pick.seq, share: 1 / count }],
          load: pick.smv / count, split: { seq: pick.seq, index: i + 1, count }, support: null });
        stationTasks.push([pick]);
      }
      decisions.push({ kind: "split", seq: pick.seq, stationIndex: stations.length - count, rpw: pick.rpw,
        rank: 1, candidates: candidates.length, loadAfter: pick.smv / count, cycle, detail: `${count}` });
    } else {
      if (!pick.isFree && !useMachine(pick.mcType, 1)) {
        return { ok: false, reason: `Not enough ${pick.mcType} machines (all ${inventory[pick.mcType] ?? 0} in use).` };
      }
      stations.push({ machine: pick.isFree ? null : pick.mcType, tasks: [{ seq: pick.seq, share: 1 }],
        load: pick.smv, split: null, support: null });
      stationTasks.push([pick]);
      current = stations.length - 1;
      decisions.push({ kind: "opened", seq: pick.seq, stationIndex: current, rpw: pick.rpw,
        rank: 1, candidates: candidates.length, loadAfter: pick.smv, cycle });
    }
    placed.add(pick.seq);
    remaining.delete(pick.seq);
  }
  return { ok: true, stations, decisions };

  // A machine op may turn a helper-only station into a machine station only if a machine is free.
  function useMachineCheck(mc: string): boolean {
    return (machinesUsed[mc] ?? 0) + 1 <= (inventory[mc] ?? 0);
  }

}
