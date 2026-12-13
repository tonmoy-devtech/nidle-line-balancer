// ─── Side-by-side comparison of the alternatives ────────────────────────────
// Every value comes from the engine evaluation or the layout summaries.
import type { LayoutAlternative, OptimizationObjective } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import { KPI_DEFINITIONS, type KpiDefinition, type KpiKey } from "../kpiFormat.ts";
import { BALANCE_NOTE_CODES } from "../lineBalancingConstants.ts";

export interface ComparisonRow {
  key: string;
  /** The shared KPI definition the row shows (label, unit, tooltip formula). */
  kpi: KpiKey;
  label: string;
  unit: string;
  /** Approved engine KPI, or a provisional Phase 3 KPI. */
  provisional: boolean;
  values: Record<OptimizationObjective, number | null>;
  /** Which direction is better, for highlighting. */
  better: "higher" | "lower" | "none";
}

type Getter = (a: LayoutAlternative) => number | null;

/**
 * Rows of the comparison. Label, unit and the provisional flag come from the
 * one shared KPI definition (KPI_DEFINITIONS), so every KPI has the same name
 * on the cards, the board and this table. `key` is the row's stable id.
 * Style SMV and the optimizer's internal target cycle are not compared: Style
 * SMV is the same for every alternative and the target cycle is not a result.
 */
const ROWS: { key: string; kpi: KpiKey; better: ComparisonRow["better"]; get: Getter }[] = [
  { key: "manpower", kpi: "layoutMP", better: "lower", get: (a) => a.evaluation?.metrics.kpis.layoutMP ?? null },
  { key: "workstations", kpi: "workstations", better: "none", get: (a) => a.layout?.workstations.length ?? null },
  { key: "bottleneck", kpi: "bottleneckWorkload", better: "lower", get: (a) => a.evaluation?.metrics.kpis.bottleneckWorkload ?? null },
  { key: "predictedBottleneck", kpi: "predictedBottleneckWorkload", better: "lower", get: (a) => a.evaluation?.metrics.kpis.predictedBottleneckWorkload ?? null },
  { key: "standardPaceOutput", kpi: "standardPaceOutput", better: "higher", get: (a) => a.evaluation?.metrics.kpis.standardPaceOutput ?? null },
  { key: "plannedOutput", kpi: "plannedOutput", better: "higher", get: (a) => a.evaluation?.metrics.kpis.plannedOutput ?? null },
  { key: "predictedOutput", kpi: "predictedOutput", better: "higher", get: (a) => a.evaluation?.metrics.kpis.predictedOutput ?? null },
  { key: "balanceEfficiency", kpi: "balanceEfficiencyPct", better: "higher", get: (a) => a.evaluation?.metrics.kpis.balanceEfficiencyPct ?? null },
  { key: "balanceLoss", kpi: "balancingLossPct", better: "lower", get: (a) => a.evaluation?.metrics.kpis.balancingLossPct ?? null },
  { key: "lineEfficiency", kpi: "predictedLineEfficiencyPct", better: "higher", get: (a) => a.evaluation?.metrics.kpis.predictedLineEfficiencyPct ?? null },
  { key: "machineUtilization", kpi: "machineUtilizationPct", better: "higher", get: (a) => a.machineUtilizationPct },
  { key: "minSkillMargin", kpi: "minSkillMargin", better: "higher", get: (a) => a.skillFit?.minSkillMargin ?? null },
  { key: "historyBacked", kpi: "historyBackedSharePct", better: "higher", get: (a) => (a.skillFit?.historyBackedShare ?? null) === null ? null : (a.skillFit?.historyBackedShare ?? 0) * 100 },
  { key: "warnings", kpi: "constraintWarnings", better: "lower", get: (a) => a.evaluation ? a.evaluation.constraints.warnings.length + a.evaluation.metrics.warnings.filter((w) => w.severity !== "info" && !BALANCE_NOTE_CODES.has(w.code)).length : null },
];

export function compareAlternatives(alternatives: readonly LayoutAlternative[]): ComparisonRow[] {
  return ROWS.map((r) => {
    const values = { maxOutput: null, minManpower: null, bestSkillFit: null } as Record<OptimizationObjective, number | null>;
    for (const a of alternatives) values[a.objective] = a.status === "ok" ? r.get(a) : null;
    const def: KpiDefinition = KPI_DEFINITIONS[r.kpi];
    return { key: r.key, kpi: r.kpi, label: def.label, unit: def.unit, provisional: def.provisional ?? false, values, better: r.better };
  });
}
