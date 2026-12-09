// ─── KPI display formatting (Phase 4c, plan §5) ─────────────────────────────
// The single place for labels, units and DISPLAY rounding. Never calculates:
// every number shown comes from the engine; rounding is for display only.

export interface KpiDefinition {
  label: string;
  unit: string;
  decimals: number;
  provisional?: boolean;
}

export const KPI_DEFINITIONS = {
  layoutMP: { label: "Layout MP (positions)", unit: "positions", decimals: 2 },
  layoutPeople: { label: "Layout MP (people)", unit: "persons", decimals: 0 },
  workstations: { label: "Workstations", unit: "WS", decimals: 0 },
  styleSmv: { label: "Style SMV", unit: "min/pc", decimals: 3 },
  bottleneckWorkload: { label: "Standard bottleneck", unit: "min/pc", decimals: 3 },
  predictedBottleneckWorkload: { label: "Predicted bottleneck", unit: "min/pc", decimals: 3 },
  standardPaceOutput: { label: "Standard-pace output", unit: "pcs/hr", decimals: 1 },
  plannedOutput: { label: "Planned output", unit: "pcs/hr", decimals: 1 },
  predictedOutput: { label: "Predicted output", unit: "pcs/hr", decimals: 1 },
  balanceEfficiencyPct: { label: "Balance efficiency", unit: "%", decimals: 1 },
  predictedLineEfficiencyPct: { label: "Line efficiency (predicted)", unit: "%", decimals: 1 },
  machineUtilizationPct: { label: "Machine utilisation", unit: "%", decimals: 1, provisional: true },
  minSkillMargin: { label: "Smallest skill margin", unit: "", decimals: 2, provisional: true },
  averagePerformance: { label: "Average performance", unit: "×", decimals: 2 },
  historyBackedSharePct: { label: "History-backed allocations", unit: "%", decimals: 0, provisional: true },
  minimumMP: { label: "Minimum MP (reference)", unit: "persons", decimals: 0 },
  targetOutput: { label: "Target output", unit: "pcs/hr", decimals: 2 },
  // Phase 4d board
  plannedMP: { label: "Planned MP", unit: "persons", decimals: 0 },
  distinctOperators: { label: "Operators", unit: "", decimals: 0 },
  unstaffedPositions: { label: "Unstaffed positions", unit: "", decimals: 0 },
  pitchTime: { label: "CL (pitch time)", unit: "min/pc", decimals: 3 },
  ucl: { label: "UCL", unit: "min/pc", decimals: 3 },
  lcl: { label: "LCL", unit: "min/pc", decimals: 3 },
  taktTime: { label: "Takt time", unit: "min/pc", decimals: 3 },
  plannedLineEfficiencyPct: { label: "Line efficiency (planned)", unit: "%", decimals: 1 },
  totalAMan: { label: "Σ A.MAN", unit: "", decimals: 2 },
  totalRMan: { label: "Σ R.MAN", unit: "", decimals: 2 },
  load: { label: "Load", unit: "min/pc", decimals: 3 },
  minutes: { label: "Minutes", unit: "min/hr", decimals: 2 },
  rate: { label: "Rate", unit: "pcs/hr", decimals: 1 },
  man: { label: "Manpower", unit: "", decimals: 2 },
  // AI Suggest comparison rows (labels shared with every other KPI view)
  balancingLossPct: { label: "Balance loss", unit: "%", decimals: 1 },
  constraintWarnings: { label: "Constraint warnings", unit: "count", decimals: 0 },
} as const satisfies Record<string, KpiDefinition>;

export type KpiKey = keyof typeof KPI_DEFINITIONS;

/** "—" for null / non-finite; otherwise the value rounded for display. */
export function formatNumber(value: number | null | undefined, decimals: number): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return "—";
  return value.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function formatKpi(key: KpiKey, value: number | null | undefined): string {
  const def: KpiDefinition = KPI_DEFINITIONS[key];
  const text = formatNumber(value, def.decimals);
  return text === "—" || !def.unit ? text : `${text}${def.unit === "%" ? " %" : ` ${def.unit}`}`;
}

/** Share 0–1 shown as a percentage (display conversion only). */
export function formatShare(share: number | null | undefined): string {
  if (share === null || share === undefined || !Number.isFinite(share)) return "—";
  return `${formatNumber(share * 100, 0)} %`;
}

export function formatElapsed(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${formatNumber(ms / 1000, 1)} s`;
}
