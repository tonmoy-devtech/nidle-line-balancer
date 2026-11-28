// ─── Side-by-side comparison of the alternatives ────────────────────────────
// Every value comes from the engine evaluation or the layout summaries.
import type { LayoutAlternative, OptimizationObjective } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export interface ComparisonRow {
  key: string;
  label: string;
  unit: string;
  /** Approved engine KPI, or a provisional Phase 3 KPI. */
  provisional: boolean;
  values: Record<OptimizationObjective, number | null>;
  /** Which direction is better, for highlighting. */
  better: "higher" | "lower" | "none";
}

type Getter = (a: LayoutAlternative) => number | null;

const ROWS: { key: string; label: string; unit: string; provisional: boolean; better: ComparisonRow["better"]; get: Getter }[] = [
  { key: "manpower", label: "Total manpower", unit: "persons", provisional: false, better: "lower", get: (a) => a.evaluation?.metrics.kpis.layoutMP ?? null },
  { key: "workstations", label: "Workstations", unit: "WS", provisional: false, better: "none", get: (a) => a.layout?.workstations.length ?? null },
  { key: "styleSmv", label: "Style SMV", unit: "min/pc", provisional: false, better: "none", get: (a) => a.evaluation?.metrics.kpis.styleSmv ?? null },
  { key: "targetCycle", label: "Target cycle", unit: "min/pc", provisional: false, better: "none", get: (a) => a.plan?.cycle ?? null },
  { key: "bottleneck", label: "Standard bottleneck", unit: "min/pc", provisional: false, better: "lower", get: (a) => a.evaluation?.metrics.kpis.bottleneckWorkload ?? null },
  { key: "predictedBottleneck", label: "Predicted bottleneck CT", unit: "min/pc", provisional: false, better: "lower", get: (a) => a.evaluation?.metrics.kpis.predictedBottleneckWorkload ?? null },
  { key: "standardPaceOutput", label: "Max output (standard pace)", unit: "pcs/hr", provisional: false, better: "higher", get: (a) => a.evaluation?.metrics.kpis.standardPaceOutput ?? null },
  { key: "plannedOutput", label: "Planned output (at Eff %)", unit: "pcs/hr", provisional: false, better: "higher", get: (a) => a.evaluation?.metrics.kpis.plannedOutput ?? null },
  { key: "predictedOutput", label: "Predicted output", unit: "pcs/hr", provisional: false, better: "higher", get: (a) => a.evaluation?.metrics.kpis.predictedOutput ?? null },
  { key: "balanceEfficiency", label: "Balance efficiency", unit: "%", provisional: false, better: "higher", get: (a) => a.evaluation?.metrics.kpis.balanceEfficiencyPct ?? null },
  { key: "balanceLoss", label: "Balance loss", unit: "%", provisional: false, better: "lower", get: (a) => a.evaluation?.metrics.kpis.balancingLossPct ?? null },
  { key: "lineEfficiency", label: "Line efficiency (predicted)", unit: "%", provisional: false, better: "higher", get: (a) => a.evaluation?.metrics.kpis.predictedLineEfficiencyPct ?? null },
  { key: "machineUtilization", label: "Machine utilisation", unit: "%", provisional: true, better: "higher", get: (a) => a.machineUtilizationPct },
  { key: "minSkillMargin", label: "Lowest skill margin", unit: "ratio", provisional: true, better: "higher", get: (a) => a.skillFit?.minSkillMargin ?? null },
  { key: "historyBacked", label: "Allocations backed by IoT history", unit: "%", provisional: true, better: "higher", get: (a) => (a.skillFit?.historyBackedShare ?? null) === null ? null : (a.skillFit?.historyBackedShare ?? 0) * 100 },
  { key: "warnings", label: "Constraint warnings", unit: "count", provisional: false, better: "lower", get: (a) => a.evaluation ? a.evaluation.constraints.warnings.length + a.evaluation.metrics.warnings.filter((w) => w.severity !== "info").length : null },
];

export function compareAlternatives(alternatives: readonly LayoutAlternative[]): ComparisonRow[] {
  return ROWS.map((r) => {
    const values = { maxOutput: null, minManpower: null, bestSkillFit: null } as Record<OptimizationObjective, number | null>;
    for (const a of alternatives) values[a.objective] = a.status === "ok" ? r.get(a) : null;
    return { key: r.key, label: r.label, unit: r.unit, provisional: r.provisional, values, better: r.better };
  });
}
