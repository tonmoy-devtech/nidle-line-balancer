import { AlertTriangle, ExternalLink, Info } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import Spinner from "../../common/Spinner.tsx";
import ProvisionalBadge from "../../common/ProvisionalBadge.tsx";
import OptimalityNote, { OptimalityBadge } from "./OptimalityNote.tsx";
import { formatKpi, formatShare, KPI_DEFINITIONS, type KpiKey } from "../../../utils/line-balancing/kpiFormat.ts";
import type { MinManpowerTarget } from "../../../utils/line-balancing/suggestPresentation.ts";
import type { LayoutAlternative } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

interface Props {
  alt: LayoutAlternative;
  target: MinManpowerTarget | null;
  canOpen: boolean;
  openDisabledReason: string | null;
  busy: boolean;
  onOpen: () => void;
  /** Action button text (4c wizard: "Open on board"; 4d-5 saved layout: "Apply to this draft…"). */
  actionLabel?: string;
  /** Where a user-entered target comes from, for the derived-target note. */
  targetSource?: string;
}

/** One AI Suggest alternative. Every number is an engine value, rounded for display only. */
export default function AlternativeCard({ alt, target, canOpen, openDisabledReason, busy, onOpen, actionLabel = "Open on board", targetSource = "step 3" }: Props) {
  const k = alt.evaluation?.metrics.kpis;
  const rows: { key: KpiKey; value: number | null | undefined; text?: string }[] = k
    ? [
        { key: "layoutMP", value: k.layoutMP },
        { key: "layoutPeople", value: k.layoutPeople },
        { key: "workstations", value: alt.layout?.workstations.length ?? null },
        { key: "predictedOutput", value: k.predictedOutput },
        { key: "standardPaceOutput", value: k.standardPaceOutput },
        { key: "balanceEfficiencyPct", value: k.balanceEfficiencyPct },
        { key: "predictedLineEfficiencyPct", value: k.predictedLineEfficiencyPct },
        { key: "minSkillMargin", value: alt.skillFit?.minSkillMargin },
        { key: "averagePerformance", value: alt.skillFit?.averagePerformance },
        { key: "historyBackedSharePct", value: null, text: formatShare(alt.skillFit?.historyBackedShare) },
        { key: "machineUtilizationPct", value: alt.machineUtilizationPct },
      ]
    : [];
  const efficiencyFlag = (key: KpiKey, value: number | null | undefined) =>
    (key === "balanceEfficiencyPct" || key === "predictedLineEfficiencyPct") && typeof value === "number" && value > 100;
  const overPlanned = alt.evaluation?.metrics.warnings.find((w) => w.code === "LAYOUT_MP_EXCEEDS_PLANNED") ?? null;
  const overHundred = alt.evaluation?.metrics.warnings.filter((w) => w.code === "EFFICIENCY_ABOVE_100") ?? [];
  const warnings = alt.evaluation ? alt.evaluation.constraints.warnings.length + alt.evaluation.metrics.warnings.filter((w) => w.severity !== "info").length : 0;

  return (
    <article className={`${ui.card} flex flex-col`} aria-label={alt.label}>
      <header className="border-b border-gray-200 px-4 py-3 dark:border-gray-700">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">{alt.label}</h3>
        <div className="mt-1"><OptimalityBadge alt={alt} /></div>
      </header>

      <div className="flex-1 space-y-3 p-4 text-sm">
        {alt.objective === "minManpower" && target && target.kind !== "none" && (
          <p className={target.kind === "derived" ? ui.notice.info : "text-xs text-gray-600 dark:text-gray-300"}>
            <Info size={14} className="mr-1 inline" aria-hidden />
            Target: <b>{formatKpi("targetOutput", target.value)}</b>
            {target.kind === "derived"
              ? <> — derived from Maximum Output's predicted output, <b>not a target you entered</b>. Enter a target in {targetSource} to use your own.</>
              : ` (entered in ${targetSource}).`}
          </p>
        )}

        {alt.status !== "ok" ? (
          <p className={`flex gap-2 ${ui.notice.warn}`}><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> {alt.reason}</p>
        ) : (
          <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
            {rows.map((r) => (
              <div key={r.key} className="min-w-0">
                <dt className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                  {KPI_DEFINITIONS[r.key].label} {r.key === "machineUtilizationPct" && <ProvisionalBadge title="Machine utilisation is a provisional Phase 3 KPI, not an approved NIDLE formula." />}
                </dt>
                <dd className={`font-semibold ${efficiencyFlag(r.key, r.value) ? "text-amber-700 dark:text-amber-300" : ""}`}>
                  {r.text ?? formatKpi(r.key, r.value)}
                  {efficiencyFlag(r.key, r.value) && <AlertTriangle size={12} className="ml-1 inline" aria-label="Above 100 %" />}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {alt.status === "ok" && (overPlanned || overHundred.length > 0) && (
          <ul className={`space-y-1 text-xs ${ui.notice.warn}`}>
            {overPlanned && <li><AlertTriangle size={12} className="mr-1 inline" aria-hidden />{overPlanned.message}</li>}
            {overHundred.map((w) => <li key={w.message}><AlertTriangle size={12} className="mr-1 inline" aria-hidden />{w.message}</li>)}
          </ul>
        )}
        {alt.status === "ok" && <p className="text-xs text-gray-500 dark:text-gray-400">{warnings} engine warning{warnings === 1 ? "" : "s"} · support mode: minutes</p>}
        <OptimalityNote alt={alt} />
      </div>

      {alt.status === "ok" && (
        <footer className="border-t border-gray-200 px-4 py-3 dark:border-gray-700">
          <button type="button" className={`${ui.buttonPrimary} w-full`} onClick={onOpen} disabled={!canOpen || busy} title={openDisabledReason ?? undefined}>
            {busy ? <Spinner size="xs" /> : <ExternalLink size={14} aria-hidden />} {actionLabel}
          </button>
          {openDisabledReason && <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{openDisabledReason}</p>}
        </footer>
      )}
    </article>
  );
}
