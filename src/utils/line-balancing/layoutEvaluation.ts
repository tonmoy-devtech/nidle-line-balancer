// ─── Layout evaluation (Phase 2) ────────────────────────────────────────────
// One call that the manual board and the future "AI Suggest" optimizer both
// use: the audited metrics (unchanged formulas) + the hard constraints.

import { computeLayoutMetrics } from "./layoutMetrics.ts";
import { validateLayoutConstraints, type ConstraintContext, type ConstraintReport } from "./layoutConstraints.ts";
import type { LayoutInput, LayoutMetrics } from "../../types/pre-production/lineBalancing.types.ts";

export interface LayoutEvaluation {
  metrics: LayoutMetrics;
  constraints: ConstraintReport;
  /**
   * True only when the layout has no error in the metrics (minute rule,
   * unassigned ops, availability, duplicates …) and no constraint error.
   * An optimizer must never return a layout with feasible = false.
   */
  feasible: boolean;
}

export function evaluateLayout(input: LayoutInput, context: ConstraintContext = {}): LayoutEvaluation {
  const metrics = computeLayoutMetrics(input);
  const constraints = validateLayoutConstraints(input, context);
  const metricErrors = metrics.warnings.filter((w) => w.severity === "error").length;
  return {
    metrics,
    constraints,
    feasible: metricErrors === 0 && metrics.minuteViolations.length === 0 && constraints.errorCount === 0,
  };
}
