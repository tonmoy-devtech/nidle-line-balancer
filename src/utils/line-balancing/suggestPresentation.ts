// ─── AI Suggest presentation (Phase 4c) ─────────────────────────────────────
// Turns engine results into display facts WITHOUT any arithmetic: optimality
// labels come only from OptimalityNote (D13), the Min Manpower target is read
// from the engine's values (D10), explanations are grouped, never rewritten.
import type { Explanation, ExplanationScope, LayoutAlternative, OptimizerInput } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import { meetsTargetOutput } from "./optimizer/objectives.ts";
import { EPSILON } from "./lineBalancingConstants.ts";
import { resolveRules } from "./optimizer/provisionalRules.ts";
import { manpowerRange, type ManpowerRange } from "./manpowerPolicy.ts";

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

/**
 * Customer target status for one alternative card. "meets"/"below" use the
 * engine's own target test (`meetsTargetOutput`, the rule Minimum Manpower is
 * held to), so a card never disagrees with the optimizer. A comparison only.
 */
export type TargetStatus =
  | { kind: "noTarget"; predicted: number | null }
  | { kind: "meets" | "below"; target: number; predicted: number | null };

export function targetStatus(alt: Pick<LayoutAlternative, "status" | "evaluation">, target: MinManpowerTarget): TargetStatus {
  const predicted = alt.evaluation?.metrics.kpis.predictedOutput ?? null;
  if (target.kind === "none") return { kind: "noTarget", predicted };
  const meets = alt.status === "ok" && alt.evaluation !== null && meetsTargetOutput(alt.evaluation, target.value);
  return { kind: meets ? "meets" : "below", target: target.value, predicted };
}

/**
 * Max Output's and Best Skill Fit's smallest skill margins, side by side.
 * `outcome` is a comparison with the engine's tie tolerance (the same EPSILON
 * Best Skill Fit uses to prefer the safer assignment); null when either side
 * has no margin to compare.
 */
export interface SkillMarginComparison {
  maxOutput: number | null;
  bestSkillFit: number | null;
  outcome: "improved" | "same" | "lower" | null;
}

export function skillMarginComparison(alternatives: readonly LayoutAlternative[]): SkillMarginComparison | null {
  const find = (o: LayoutAlternative["objective"]) => alternatives.find((a) => a.objective === o && a.status === "ok");
  const max = find("maxOutput");
  const best = find("bestSkillFit");
  if (!max || !best) return null;
  const maxOutput = max.skillFit?.minSkillMargin ?? null;
  const bestSkillFit = best.skillFit?.minSkillMargin ?? null;
  let outcome: SkillMarginComparison["outcome"] = null;
  if (maxOutput !== null && bestSkillFit !== null) {
    outcome = bestSkillFit > maxOutput + EPSILON ? "improved" : bestSkillFit < maxOutput - EPSILON ? "lower" : "same";
  }
  return { maxOutput, bestSkillFit, outcome };
}

/** The manpower policy range the run was computed with (its Planned MP and resolved rules). */
export function suggestManpowerRange(input: Pick<OptimizerInput, "settings" | "rules">): ManpowerRange | null {
  return manpowerRange(input.settings.plannedMP, resolveRules(input.rules).manpowerTolerance);
}

export const EXPLANATION_GROUPS:{ scope: ExplanationScope; title: string }[] = [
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

/**
 * When no objective has a layout: the causes to name in the banner, read from
 * the engine's own reasons. Maximum Output and Minimum Manpower each state a
 * cause and a fix; Best Skill Fit only depends on Maximum Output, so it adds
 * nothing. Identical reasons are listed once. A selection, never rewritten.
 */
export function noResultCauses(alternatives: readonly LayoutAlternative[]): string[] {
  if (alternatives.length === 0 || alternatives.some((a) => a.status === "ok")) return [];
  const reasons = alternatives
    .filter((a) => a.objective !== "bestSkillFit" && a.status === "infeasible" && a.reason)
    .map((a) => a.reason as string);
  return [...new Set(reasons)];
}
