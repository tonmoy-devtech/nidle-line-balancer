// ─── Task graph for the optimizer ───────────────────────────────────────────
// Wraps the Phase 2 precedence graph and adds what the balancer needs:
// successor sets and the Ranked Positional Weight (RPW) of every operation.
//   RPW(op) = SMV(op) + Σ SMV of all operations that (transitively) follow it.
import { FREE_TYPES } from "../lineBalancingConstants.ts";
import { buildPrecedenceGraph } from "../precedence.ts";
import { normalizeMcType, positiveOrNull, WarningCollector } from "../lineBalancingValidation.ts";
import type { EngineWarning, OBOperation } from "../../../types/pre-production/lineBalancing.types.ts";

export interface TaskInfo {
  seq: number;
  operation: string;
  mcType: string;
  smv: number;
  part: string;
  isFree: boolean;
  trainingRequired: boolean;
  preds: number[];
  succs: number[];
  rpw: number;
}

export interface TaskGraph {
  tasks: Map<number, TaskInfo>;
  /** Flow order (topological), or null on a cycle. */
  order: number[] | null;
  styleSmv: number;
  warnings: EngineWarning[];
}

export function buildTaskGraph(
  ob: readonly OBOperation[],
  assemblyPartNames: readonly string[],
  helperMachineTypes: readonly string[],
): TaskGraph {
  const warnings = new WarningCollector();
  const graph = buildPrecedenceGraph(ob, warnings, { assemblyPartNames: new Set(assemblyPartNames) });
  const free = new Set([...FREE_TYPES, ...helperMachineTypes.map(normalizeMcType)]);

  const tasks = new Map<number, TaskInfo>();
  for (const op of ob) {
    if (tasks.has(op.seq)) continue;
    const smv = positiveOrNull(op.smv);
    if (smv === null) {
      warnings.add("INVALID_SMV", "error", `Operation seq ${op.seq} has an invalid SMV; it cannot be balanced.`, { seq: op.seq });
      continue;
    }
    const mc = normalizeMcType(op.mcType);
    tasks.set(op.seq, {
      seq: op.seq,
      operation: op.operation,
      mcType: mc,
      smv,
      part: (op.part?.partName ?? "").trim().toUpperCase(),
      isFree: free.has(mc),
      trainingRequired: Boolean(op.isTrainingRequired),
      preds: [...(graph.predecessors.get(op.seq) ?? [])],
      succs: [],
      rpw: 0,
    });
  }
  for (const t of tasks.values()) for (const p of t.preds) tasks.get(p)?.succs.push(t.seq);

  // RPW over transitive successors (reverse flow order).
  const order = graph.topologicalOrder;
  if (order) {
    const below = new Map<number, Set<number>>();
    for (const seq of [...order].reverse()) {
      const t = tasks.get(seq);
      if (!t) continue;
      const set = new Set<number>();
      for (const s of t.succs) {
        set.add(s);
        for (const x of below.get(s) ?? []) set.add(x);
      }
      below.set(seq, set);
      t.rpw = t.smv + [...set].reduce((sum, s) => sum + (tasks.get(s)?.smv ?? 0), 0);
    }
  }
  const styleSmv = [...tasks.values()].reduce((s, t) => s + t.smv, 0);
  return { tasks, order, styleSmv, warnings: warnings.items };
}
