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

/**
 * Short formula / meaning of a KPI, shown as its tooltip (board KPI strip,
 * AI Suggest Compare table). Text only: each line restates what the engine
 * already computes (lineBalancingCalculations F20–F29, layoutMetrics,
 * optimizer/layoutSummaries, optimizer/layoutComparison). An array's first
 * line is the formula; the rest explain it.
 */
export type KpiFormula = string | readonly string[];

export const KPI_FORMULAS = {
  layoutMP: ["Σ available minutes of active workstations ÷ 60", "Positions the layout uses: 60 available min = 1 position."],
  workstations: "Number of workstations in the layout.",
  bottleneckWorkload: ["Slowest operation at standard pace (min/pc)", "Standard-pace output = 60 ÷ this."],
  predictedBottleneckWorkload: "Slowest operation with the operators' real performance (min/pc).",
  standardPaceOutput: ["60 ÷ standard bottleneck", "Output at standard pace (pcs/hr)."],
  predictedOutput: "60 ÷ predicted bottleneck × (1 − NPT %). Uses each operator's real performance.",
  balanceEfficiencyPct: ["Standard-pace ÷ Potential × 100", "How evenly work is shared across the line."],
  balancingLossPct: ["(Potential − Standard-pace) ÷ Potential × 100", "= 100 % − Balance efficiency."],
  predictedLineEfficiencyPct: ["Predicted output × SMV ÷ (Layout MP × 60) × 100", "How productively the people on the line use their time."],
  machineUtilizationPct: [
    "Σ machine busy time ÷ (machine stations × standard bottleneck) × 100",
    "Provisional Phase 3 KPI. Helper / free-machine stations are not counted.",
  ],
  minSkillMargin: [
    "Lowest (operator skill − Minimum machine skill)",
    "Over staffed machine workstations. Provisional; below 0 = under the minimum.",
  ],
  historyBackedSharePct: [
    "History-backed allocations ÷ all allocations × 100",
    "Allocations whose performance comes from IoT history. Provisional.",
  ],
  constraintWarnings: [
    "Constraint warnings + engine warnings",
    "Info messages and balance notes (above UCL / below LCL) are not counted.",
  ],
} as const satisfies Partial<Record<KpiKey, KpiFormula>>;

/** The KPI's tooltip text, or null when it has none. */
export function kpiFormula(key: KpiKey): KpiFormula | null {
  return (KPI_FORMULAS as Partial<Record<KpiKey, KpiFormula>>)[key] ?? null;
}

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
