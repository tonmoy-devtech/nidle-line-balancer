// ─── Layout evaluation (Phase 2) ────────────────────────────────────────────
// One call that the manual board and the future "AI Suggest" optimizer both
// use: the audited metrics (unchanged formulas) + the hard constraints.

import { computeLayoutMetrics } from "./layoutMetrics.ts";
import { validateLayoutConstraints, type ConstraintContext, type ConstraintReport } from "./layoutConstraints.ts";
import { manpowerPolicyWarnings, manpowerRange } from "./manpowerPolicy.ts";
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
  const constraints = withManpowerPolicy(validateLayoutConstraints(input, context), metrics, input, context);
  const metricErrors = metrics.warnings.filter((w) => w.severity === "error").length;
  return {
    metrics,
    constraints,
    feasible: metricErrors === 0 && metrics.minuteViolations.length === 0 && constraints.errorCount === 0,
  };
}

/**
 * Manpower policy (manpowerPolicy.ts): Layout MP (people) must lie within the
 * range around Planned MP. Out of range is a hard constraint error, reported
 * with the other constraints; the layout itself is never changed.
 */
function withManpowerPolicy(report: ConstraintReport, metrics: LayoutMetrics, input: LayoutInput, context: ConstraintContext): ConstraintReport {
  if (context.manpowerTolerance === undefined || context.manpowerTolerance === null) return report;
  const found = manpowerPolicyWarnings(metrics.kpis.layoutPeople, manpowerRange(input.settings.plannedMP, context.manpowerTolerance));
  if (found.length === 0) return report;
  return {
    ...report,
    warnings: [...report.warnings, ...found],
    errorCount: report.errorCount + found.filter((w) => w.severity === "error").length,
  };
}
