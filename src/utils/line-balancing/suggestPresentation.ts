// ─── AI Suggest presentation (Phase 4c) ─────────────────────────────────────
// Turns engine results into display facts WITHOUT any arithmetic: optimality
// labels come only from OptimalityNote (D13), the Min Manpower target is read
// from the engine's values (D10), explanations are grouped, never rewritten.
import type { Explanation, ExplanationScope, LayoutAlternative, OptimizerInput } from "../../types/pre-production/lineBalancingOptimizer.types.ts";

export type LabelTone = "proven" | "heuristic" | "exact" | "none";

export interface OptimalityLabel {
  text: string;
  tone: LabelTone;
}

/** D13: badge text from `provenOptimal` and the objective only (Max Output: judged on predicted output, engine 1.1.0). */
export function optimalityLabel(alt: Pick<LayoutAlternative, "objective" | "status" | "optimality">): OptimalityLabel {
  if (alt.status === "notRun") return { text: "Not run: no target output", tone: "none" };
  if (alt.status !== "ok") return { text: "No feasible result", tone: "none" };
  switch (alt.objective) {
    case "maxOutput":
      return alt.optimality.provenOptimal ? { text: "Proven optimal predicted output", tone: "proven" } : { text: "Estimated, not proven optimal", tone: "heuristic" };
    case "minManpower":
      return alt.optimality.provenOptimal ? { text: "Proven minimum", tone: "proven" } : { text: "Estimated, not proven minimal", tone: "heuristic" };
    case "bestSkillFit":
      return { text: "Exact assignment on an estimated plan", tone: "exact" };
  }
}

export type MinManpowerTarget = { kind: "entered"; value: number } | { kind: "none" };

/** D10 (simplification Phase 3): the REQUIRED target Minimum Manpower works to; none = not run. */
export function minManpowerTarget(input: Pick<OptimizerInput, "settings">): MinManpowerTarget {
  const typed = input.settings.targetOutputPerHour;
  return typed === null ? { kind: "none" } : { kind: "entered", value: typed };
}

export const EXPLANATION_GROUPS: { scope: ExplanationScope; title: string }[] = [
  { scope: "layout", title: "Layout summary" },
  { scope: "diagnosis", title: "Diagnosis" },
  { scope: "workstation", title: "Workstations" },
  { scope: "operator", title: "Operators" },
];

/** Groups explanations by scope, keeping each exactly once and in its original order. */
export function groupExplanations(explanations: readonly Explanation[]): { scope: ExplanationScope; title: string; items: Explanation[] }[] {
  return EXPLANATION_GROUPS.map((g) => ({ ...g, items: explanations.filter((e) => e.scope === g.scope) })).filter((g) => g.items.length > 0);
}

/**
 * Objectives whose value is the better one in a comparison row, using the
 * row's own direction (`better`). Empty when the row has no direction, fewer
 * than two values, or all values are equal. A selection, not a calculation.
 */
export function betterObjectives(
  row: { better: "higher" | "lower" | "none"; values: Partial<Record<string, number | null>> },
  objectives: readonly string[],
): string[] {
  if (row.better === "none") return [];
  const present = objectives.filter((o) => typeof row.values[o] === "number") as string[];
  if (present.length < 2) return [];
  const values = present.map((o) => row.values[o] as number);
  const best = row.better === "higher" ? Math.max(...values) : Math.min(...values);
  if (values.every((v) => v === best)) return [];
  return present.filter((o) => row.values[o] === best);
}
