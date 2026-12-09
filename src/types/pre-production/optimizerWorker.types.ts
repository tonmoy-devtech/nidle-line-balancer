// ─── Optimizer worker contract (Phase 4c) ───────────────────────────────────
// Plain, structured-clone-safe messages between the UI thread and the worker.
// Spec: docs/phase-4/phase-4c-scope.md §7.2.
import type { LayoutAlternative, OptimizationObjective, OptimizerInput } from "./lineBalancingOptimizer.types.ts";
import type { ComparisonRow } from "../../utils/line-balancing/optimizer/layoutComparison.ts";
import type { RuleSensitivity } from "../../utils/line-balancing/optimizer/ruleSensitivity.ts";

export const OPTIMIZER_STAGE_COUNT = 3;

export interface OptimizerJobResult {
  alternatives: LayoutAlternative[];
  comparison: ComparisonRow[];
  /** Which provisional rule limits Maximum Output's balance efficiency (computed after the three objectives). */
  ruleSensitivity: RuleSensitivity;
}

/** main → worker */
export type WorkerRequest = { type: "run"; requestId: number; input: OptimizerInput };

/** worker → main */
export type WorkerResponse =
  | { type: "progress"; requestId: number; stage: OptimizationObjective; label: string; completed: number; total: number; elapsedMs: number }
  | { type: "result"; requestId: number; result: OptimizerJobResult; elapsedMs: number }
  | { type: "error"; requestId: number; message: string };
