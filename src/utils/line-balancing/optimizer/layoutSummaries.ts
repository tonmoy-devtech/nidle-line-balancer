// ─── Comparison summaries for a generated layout ────────────────────────────
// Skill fit and machine utilisation. Machine utilisation is a NEW Phase 3 KPI
// (provisional definition, docs/phase-3 §5):
//   Σ machine-station standard loads ÷ (machine stations × standard bottleneck) × 100
// = average share of each machine's time spent sewing at the line's output.
import { normalizeOperator } from "../lineBalancingValidation.ts";
import { buildSkillIndex, skillMarginOf } from "../skillRule.ts";
import type { LayoutEvaluation } from "../layoutEvaluation.ts";
import type { LayoutInput } from "../../../types/pre-production/lineBalancing.types.ts";
import type { OptimizerInput, ProvisionalRules, SkillFitSummary } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { isFreeMachine } from "./layoutMaterializer.ts";

export function skillFitSummary(
  input: OptimizerInput,
  rules: ProvisionalRules,
  layout: LayoutInput,
  evaluation: LayoutEvaluation,
): SkillFitSummary {
  let minMargin: number | null = null;
  const skills = buildSkillIndex(input.machineSkills);
  for (const ws of layout.workstations) {
    const operator = normalizeOperator(ws.operator);
    if (operator === null || ws.assignOps.length === 0 || isFreeMachine(ws.mcType, input.helperMachineTypes)) continue;
    const margin = skillMarginOf(skills.get(operator, ws.mcType), rules.minSkillPerformance, rules.allowMissingSkill ?? false);
    minMargin = minMargin === null ? margin : Math.min(minMargin, margin);
  }
  const entries = evaluation.metrics.workstations.flatMap((w) => w.entries);
  return {
    minSkillMargin: minMargin,
    averagePerformance: entries.length ? entries.reduce((s, e) => s + e.performance.performance, 0) / entries.length : null,
    historyBackedShare: entries.length ? entries.filter((e) => e.performance.source === "history").length / entries.length : null,
  };
}

/**
 * Machine busy time per piece at a station = Σ over its allocations of
 * effective SMV × (share of that operation's pieces made here = entry rate ÷ op rate).
 * Utilisation = Σ busy ÷ (machine stations × standard bottleneck) × 100.
 */
export function machineUtilizationPct(input: OptimizerInput, evaluation: LayoutEvaluation): number | null {
  const bottleneck = evaluation.metrics.kpis.bottleneckWorkload;
  if (bottleneck === null || bottleneck <= 0) return null;
  const opRate = new Map(evaluation.metrics.operations.map((o) => [o.seq, o.rate]));
  const machineStations = evaluation.metrics.workstations.filter(
    (w) => w.entries.length > 0 && !isFreeMachine(w.mcType, input.helperMachineTypes));
  if (machineStations.length === 0) return null;
  let busy = 0;
  for (const w of machineStations) {
    for (const e of w.entries) {
      const rate = opRate.get(e.seq);
      if (rate === null || rate === undefined || rate <= 0) return null;
      busy += e.effectiveSmv * (e.rate / rate);
    }
  }
  return (busy / (machineStations.length * bottleneck)) * 100;
}
