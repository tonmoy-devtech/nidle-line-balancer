import { useMemo } from "react";
import { AlertTriangle, CheckCircle2, Info } from "lucide-react";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { issueGroups } from "../../../utils/line-balancing/board/boardSelectors.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";
import type { EngineWarning } from "../../../types/pre-production/lineBalancing.types.ts";

/** Every engine finding, grouped; each links to the workstation card or OB row it names. */
export default function ConstraintPanel() {
  const { doc, evaluation } = useLayoutEditor();
  const g = useMemo(() => issueGroups(evaluation), [evaluation]);
  const idByNo = useMemo(() => new Map(doc.layout.workstations.map((w) => [w.no, w.id])), [doc.layout.workstations]);

  const focusTarget = (w: { wsNo?: number; seq?: number }) => {
    const id = w.wsNo !== undefined && idByNo.has(w.wsNo) ? `ws-card-${idByNo.get(w.wsNo)}` : w.seq !== undefined ? `ob-row-${w.seq}` : null;
    const el = id ? document.getElementById(id) : null;
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus({ preventScroll: true });
    }
  };
  const target = (w: EngineWarning) => (w.wsNo !== undefined ? `WS${w.wsNo}` : w.seq !== undefined ? `op ${w.seq}` : null);

  const list = (title: string, items: EngineWarning[], tone: "error" | "warn" | "info") =>
    items.length > 0 && (
      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">{title} ({items.length})</h3>
        <ul className="space-y-1">
          {items.map((w, i) => (
            <li key={i}>
              <button type="button" onClick={() => focusTarget(w)} disabled={!target(w)} className={`flex w-full gap-1.5 rounded px-2 py-1 text-left text-xs hover:bg-gray-100 disabled:cursor-default dark:hover:bg-gray-800 ${tone === "error" ? "text-rose-800 dark:text-rose-200" : tone === "warn" ? "text-amber-900 dark:text-amber-200" : "text-gray-600 dark:text-gray-300"}`}>
                {tone === "info" ? <Info size={12} className="mt-0.5 shrink-0" aria-hidden /> : <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />}
                <span>{target(w) && <b className="mr-1">{target(w)}</b>}{w.message}</span>
              </button>
            </li>
          ))}
        </ul>
      </section>
    );

  const clean = g.minuteViolations.length === 0 && g.errorCount === 0 && g.warnings.length === 0;
  return (
    <aside id="constraint-panel" tabIndex={-1} className="space-y-3 rounded-lg bg-white p-3 shadow-sm dark:bg-[#1a2232]" aria-label="Constraints and warnings">
      <h2 className="text-sm font-semibold">Constraints &amp; warnings</h2>
      {clean && <p className="flex items-center gap-1 text-xs text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={14} aria-hidden /> No errors or warnings from the engine.</p>}
      {g.minuteViolations.length > 0 && (
        <section>
          <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Minute rule: Assigned + Support ≤ Available ({g.minuteViolations.length})</h3>
          <ul className="space-y-1">
            {g.minuteViolations.map((v) => (
              <li key={`${v.wsId}-${v.unitId}`}>
                <button type="button" onClick={() => focusTarget({ wsNo: v.wsNo })} className="w-full rounded px-2 py-1 text-left text-xs text-rose-800 hover:bg-gray-100 dark:text-rose-200 dark:hover:bg-gray-800">
                  <b>WS{v.wsNo}</b>: available {formatKpi("minutes", v.availableMinutes)}, assigned {formatKpi("minutes", v.assignedMinutes)}, support {formatKpi("minutes", v.supportMinutes)} → total {formatKpi("minutes", v.totalMinutes)}, <b>excess {formatKpi("minutes", v.excessMinutes)}</b>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      {list("Constraint errors", g.constraintErrors, "error")}
      {list("Calculation errors", g.metricErrors, "error")}
      {list("Warnings", g.warnings, "warn")}
      {g.balanceNotes.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-gray-500 dark:text-gray-400">Balance notes: operations above UCL / below LCL ({g.balanceNotes.length})</summary>
          {list("Above UCL", g.balanceNotes.filter((w) => w.code === "OVER_UCL"), "warn")}
          {list("Below LCL", g.balanceNotes.filter((w) => w.code === "UNDER_LCL"), "info")}
        </details>
      )}
      {g.info.length > 0 && (
        <details>
          <summary className="cursor-pointer text-xs text-gray-500 dark:text-gray-400">Info ({g.info.length})</summary>
          {list("Info", g.info, "info")}
        </details>
      )}
    </aside>
  );
}
