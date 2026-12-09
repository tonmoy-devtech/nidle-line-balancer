import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { formatKpi, type KpiKey } from "../../../utils/line-balancing/kpiFormat.ts";
import { issueGroups, outputNullReason } from "../../../utils/line-balancing/board/boardSelectors.ts";
import { KPI_DEFINITIONS } from "../../../utils/line-balancing/kpiFormat.ts";

const OUTPUT_KEYS = new Set<KpiKey>(["bottleneckWorkload", "standardPaceOutput", "plannedOutput", "predictedOutput", "balanceEfficiencyPct", "plannedLineEfficiencyPct", "predictedLineEfficiencyPct", "totalAMan"]);
const EFFICIENCY_KEYS = new Set<KpiKey>(["balanceEfficiencyPct", "plannedLineEfficiencyPct", "predictedLineEfficiencyPct"]);
const WARN_TEXT = "text-amber-700 dark:text-amber-300";

/** Line KPIs exactly as the engine computed them; "—" carries the engine's reason. */
export default function KpiStrip() {
  const { evaluation } = useLayoutEditor();
  const k = evaluation.metrics.kpis;
  const nullReason = outputNullReason(evaluation);
  const issues = issueGroups(evaluation);
  const items: [KpiKey, number | null][] = [
    ["layoutMP", k.layoutMP], ["layoutPeople", k.layoutPeople], ["plannedMP", k.plannedMP], ["distinctOperators", k.distinctOperators], ["unstaffedPositions", k.unstaffedPositions],
    ["standardPaceOutput", k.standardPaceOutput], ["plannedOutput", k.plannedOutput], ["predictedOutput", k.predictedOutput],
    ["balanceEfficiencyPct", k.balanceEfficiencyPct], ["plannedLineEfficiencyPct", k.plannedLineEfficiencyPct], ["predictedLineEfficiencyPct", k.predictedLineEfficiencyPct],
    ["bottleneckWorkload", k.bottleneckWorkload], ["pitchTime", k.pitchTime], ["ucl", k.ucl], ["lcl", k.lcl], ["taktTime", k.taktTime],
    ["minimumMP", k.minimumMP], ["totalAMan", k.totalAMan], ["totalRMan", k.totalRMan],
  ];
  // Engine warnings shown on the KPI itself (the engine raised them; nothing is recomputed here).
  const codes = new Set(evaluation.metrics.warnings.map((w) => w.code));
  const overPlanned = codes.has("LAYOUT_MP_EXCEEDS_PLANNED");
  const flag = (key: KpiKey, value: number | null): string | null => {
    if (EFFICIENCY_KEYS.has(key) && value !== null && value > 100) return "Above 100 %: check the performance data, SMVs and available minutes.";
    if ((key === "layoutMP" || key === "layoutPeople") && overPlanned) return "Higher than Planned MP.";
    return null;
  };
  return (
    <section className="rounded-lg bg-white p-3 shadow-sm dark:bg-[#1a2232]" aria-label="Line KPIs">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${evaluation.feasible ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300"}`}>
          {evaluation.feasible ? <CheckCircle2 size={12} aria-hidden /> : <XCircle size={12} aria-hidden />} {evaluation.feasible ? "Feasible" : "Not feasible"}
        </span>
        <a href="#constraint-panel" className="rounded-full bg-gray-100 px-2 py-0.5 hover:underline dark:bg-gray-800">{issues.minuteViolations.length} minute violation{issues.minuteViolations.length === 1 ? "" : "s"}</a>
        <a href="#constraint-panel" className="rounded-full bg-gray-100 px-2 py-0.5 hover:underline dark:bg-gray-800">{issues.errorCount} error{issues.errorCount === 1 ? "" : "s"}</a>
        <a href="#constraint-panel" className="rounded-full bg-gray-100 px-2 py-0.5 hover:underline dark:bg-gray-800">{issues.warnings.length} warning{issues.warnings.length === 1 ? "" : "s"}</a>
        <span className="text-gray-500 dark:text-gray-400">{k.assignedOperationCount} assigned · {k.unassignedOperationCount} unassigned · {k.invalidAllocationCount} invalid allocation</span>
        {k.bottleneckSeqs.length > 0 && <span className="text-gray-500 dark:text-gray-400">bottleneck op {k.bottleneckSeqs.join(", ")}</span>}
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-3 md:grid-cols-6 xl:grid-cols-9">
        {items.map(([key, value]) => {
          const warn = flag(key, value);
          return (
            <div key={key} className="min-w-0">
              <dt className="truncate text-[11px] text-gray-500 dark:text-gray-400" title={KPI_DEFINITIONS[key].label}>{KPI_DEFINITIONS[key].label}</dt>
              <dd className={`font-semibold ${warn ? WARN_TEXT : ""}`} title={warn ?? (value === null && OUTPUT_KEYS.has(key) ? nullReason ?? undefined : undefined)}>
                {formatKpi(key, value)}{warn && <AlertTriangle size={12} className="ml-1 inline" aria-label={warn} />}
              </dd>
            </div>
          );
        })}
      </dl>
      {nullReason && <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">Output KPIs: {nullReason}</p>}
    </section>
  );
}
