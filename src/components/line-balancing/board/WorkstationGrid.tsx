import { useMemo } from "react";
import { Link2 } from "lucide-react";
import WorkstationCard from "./WorkstationCard.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { boardBlocks, workstationViews } from "../../../utils/line-balancing/board/boardSelectors.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";

/** Workstation cards in WS order; a merged unit is framed with its unit-level engine values. */
export default function WorkstationGrid() {
  const { doc, evaluation } = useLayoutEditor();
  const views = useMemo(() => workstationViews(doc, evaluation), [doc, evaluation]);
  const blocks = useMemo(() => boardBlocks(views), [views]);
  const targets = useMemo(() => [...doc.layout.workstations].sort((a, b) => a.no - b.no), [doc.layout.workstations]);
  const names = useMemo(() => new Map(doc.context.operators.map((o) => [o.id, o.name])), [doc.context.operators]);
  const nameOf = (id: string | null) => (id ? `${names.get(id) ?? id}${names.has(id) ? ` (${id})` : ""}` : null);
  const mergeWarnings = useMemo(
    () => evaluation.metrics.warnings.filter((w) => ["MERGED_AV_NOT_60", "MERGED_OPERATOR_MISMATCH", "MERGE_TOO_SMALL", "DUPLICATE_MERGE_MEMBER", "UNKNOWN_MERGE_WORKSTATION"].includes(w.code)),
    [evaluation],
  );

  if (views.length === 0) {
    return <p className="rounded-lg border border-dashed border-gray-300 p-6 text-center text-sm text-gray-500 dark:border-gray-600">No workstations yet. Adding workstations comes with workstation management (Phase 4d-3).</p>;
  }
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4" aria-label="Workstations">
      {blocks.map((b) =>
        b.kind === "single" ? (
          <WorkstationCard key={b.view.ws.id} view={b.view} targets={targets} operatorName={nameOf(b.view.metrics?.operator ?? (b.view.ws.operator || null))} />
        ) : (
          <section key={b.unit.id} className="rounded-xl border-2 border-violet-300 p-2 sm:col-span-2 dark:border-violet-500/40" aria-label={`Merged workstations ${b.unit.wsNos.join(", ")}`}>
            <header className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 px-1 text-xs">
              <span className="flex items-center gap-1 font-semibold text-violet-800 dark:text-violet-300"><Link2 size={12} aria-hidden /> Merged WS{b.unit.wsNos.join(" + WS")}</span>
              <span>Operator: {nameOf(b.unit.operator) ?? "unstaffed"}</span>
              <span>Σ Av {formatKpi("minutes", b.unit.availableMinutes)}</span>
              <span>Group load {formatKpi("load", b.unit.load)}</span>
              <span className={b.unit.minuteValid ? "text-emerald-700 dark:text-emerald-300" : "font-medium text-rose-700 dark:text-rose-300"}>{b.unit.minuteValid ? "Minute rule OK" : "Minute rule broken"}</span>
            </header>
            {mergeWarnings.filter((w) => w.wsNo !== undefined && b.unit.wsNos.includes(w.wsNo)).map((w, i) => (
              <p key={i} className="mb-2 rounded bg-amber-50 px-2 py-1 text-[11px] text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">{w.message}</p>
            ))}
            <div className="grid gap-2 sm:grid-cols-2">
              {b.views.map((v) => <WorkstationCard key={v.ws.id} view={v} targets={targets} operatorName={nameOf(v.metrics?.operator ?? (v.ws.operator || null))} />)}
            </div>
          </section>
        ),
      )}
    </div>
  );
}
