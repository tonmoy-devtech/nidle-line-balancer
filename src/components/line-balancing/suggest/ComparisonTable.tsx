import { useId } from "react";
import * as ui from "../../common/uiClasses.ts";
import ProvisionalBadge from "../../common/ProvisionalBadge.tsx";
import FormulaTooltip, { TOOLTIP_ABOVE_START, TOOLTIP_BELOW_START } from "../../common/FormulaTooltip.tsx";
import { formatNumber, kpiFormula, type KpiKey } from "../../../utils/line-balancing/kpiFormat.ts";
import { betterObjectives } from "../../../utils/line-balancing/suggestPresentation.ts";
import type { ComparisonRow } from "../../../utils/line-balancing/optimizer/layoutComparison.ts";
import type { LayoutAlternative, OptimizationObjective } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

const decimalsFor = (unit: string) => (unit === "min/pc" ? 3 : unit === "%" || unit === "pcs/hr" ? 1 : 2);

/** Rows the engine still computes but the Compare card does not show (output is on each card's target panel). */
const HIDDEN_KPIS: ReadonlySet<KpiKey> = new Set<KpiKey>(["plannedOutput", "predictedOutput"]);

/** The KPI name, with the same hover / focus formula tooltip as the board's KPI strip. */
function KpiLabel({ row, openAbove }: { row: ComparisonRow; openAbove: boolean }) {
  const tipId = useId();
  const formula = kpiFormula(row.kpi);
  if (!formula) return <>{row.label}</>;
  return (
    <span className="group relative inline-block rounded underline decoration-dotted underline-offset-2 outline-none focus-visible:ring-2 focus-visible:ring-[#7367f0]" tabIndex={0} aria-describedby={tipId}>
      {row.label}
      <FormulaTooltip id={tipId} formula={formula} position={openAbove ? TOOLTIP_ABOVE_START : TOOLTIP_BELOW_START} />
    </span>
  );
}

/** The engine's compareAlternatives rows; the "better" highlight comes from each row's own direction. */
export default function ComparisonTable({ rows, alternatives }: { rows: readonly ComparisonRow[]; alternatives: readonly LayoutAlternative[] }) {
  const usable = alternatives.filter((a) => a.status === "ok").map((a) => a.objective);
  const isBest = (row: ComparisonRow, o: OptimizationObjective) => betterObjectives(row, usable).includes(o);
  const shown = rows.filter((row) => !HIDDEN_KPIS.has(row.kpi));
  return (
    <div className={ui.tableWrap}>
      <table className="w-full min-w-[640px] text-sm">
        <thead>
          <tr>
            <th className={ui.th} scope="col">KPI</th>
            {alternatives.map((a) => <th key={a.objective} className={`${ui.th} text-right`} scope="col">{a.label}</th>)}
          </tr>
        </thead>
        <tbody>
          {shown.map((row, i) => (
            <tr key={row.key} className="border-t border-gray-100 dark:border-gray-800">
              <th scope="row" className={`${ui.td} text-left font-medium`}>
                {/* The last rows open their tip upwards so it stays inside the scrolling table. */}
                <KpiLabel row={row} openAbove={i >= shown.length - 3} /> <span className="font-normal text-gray-500 dark:text-gray-400">{row.unit && !row.label.includes(`(${row.unit})`) ? `(${row.unit})` : ""}</span>
                {row.provisional && <span className="ml-1"><ProvisionalBadge /></span>}
              </th>
              {alternatives.map((a) => {
                const best = isBest(row, a.objective);
                return (
                  <td key={a.objective} className={`${ui.td} text-right font-mono ${best ? "font-bold text-emerald-700 dark:text-emerald-300" : ""}`}>
                    {a.status !== "ok" ? <span className="font-sans text-xs text-gray-500">{a.status === "notRun" ? "not run" : "no result"}</span> : formatNumber(row.values[a.objective], decimalsFor(row.unit))}
                    {best && <span className="sr-only"> (better)</span>}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 px-3 text-xs text-gray-500 dark:text-gray-400">Bold green marks the better value where the KPI has a direction. No alternative is ranked overall: the trade-off is yours.</p>
    </div>
  );
}
