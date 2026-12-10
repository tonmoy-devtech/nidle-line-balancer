import { AlertTriangle, CheckCircle2, ExternalLink, Info } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import Spinner from "../../common/Spinner.tsx";
import OptimalityNote, { OptimalityBadge } from "./OptimalityNote.tsx";
import { formatKpi, KPI_DEFINITIONS, type KpiKey } from "../../../utils/line-balancing/kpiFormat.ts";
import { targetStatus, type MinManpowerTarget, type SkillMarginComparison, type TargetStatus } from "../../../utils/line-balancing/suggestPresentation.ts";
import { describeManpowerRange, manpowerStatus, type ManpowerRange } from "../../../utils/line-balancing/manpowerPolicy.ts";
import type { LayoutAlternative } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

interface Props {
  alt: LayoutAlternative;
  /** The customer target, shown on every card; null while there is no result. */
  target: MinManpowerTarget | null;
  /** Max Output vs Best Skill Fit smallest skill margins (shown on those two cards). */
  margins?: SkillMarginComparison | null;
  /** The manpower policy range the run used (Planned MP ± tolerance). */
  manpower?: ManpowerRange | null;
  canOpen: boolean;
  openDisabledReason: string | null;
  busy: boolean;
  onOpen: () => void;
  /** Action button text (4c wizard: "Open on board"; 4d-5 saved layout: "Apply to this draft…"). */
  actionLabel?: string;
  /** Where a user-entered target comes from, for the derived-target note. */
  targetSource?: string;
}

const STATUS_BADGE = {
  meets: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300",
  below: "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-500/40 dark:bg-rose-500/10 dark:text-rose-300",
  noTarget: "border-gray-300 bg-gray-50 text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300",
};

/** Customer target, predicted output and whether the target is met — a comparison, never a calculation. */
function TargetPanel({ status, targetSource }: { status: TargetStatus; targetSource: string }) {
  const statusText = status.kind === "meets" ? "Meets Target" : status.kind === "below" ? "Below Target" : "No target set";
  return (
    <dl className="grid grid-cols-3 gap-2 rounded-md border border-gray-200 p-2 dark:border-gray-700" aria-label="Customer target">
      <div className="min-w-0">
        <dt className="text-xs text-gray-500 dark:text-gray-400">Customer target</dt>
        <dd className="font-semibold">{status.kind === "noTarget" ? "Not set" : formatKpi("targetOutput", status.target)}</dd>
        <dd className="text-[11px] text-gray-500 dark:text-gray-400">{status.kind === "noTarget" ? `Enter it in ${targetSource}` : `Entered in ${targetSource}`}</dd>
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-gray-500 dark:text-gray-400">{KPI_DEFINITIONS.predictedOutput.label}</dt>
        <dd className="font-semibold">{formatKpi("predictedOutput", status.predicted)}</dd>
      </div>
      <div className="min-w-0">
        <dt className="text-xs text-gray-500 dark:text-gray-400">Status</dt>
        <dd>
          <span className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${STATUS_BADGE[status.kind]}`}>
            {status.kind === "meets" ? <CheckCircle2 size={12} aria-hidden /> : status.kind === "below" ? <AlertTriangle size={12} aria-hidden /> : null}
            {statusText}
          </span>
        </dd>
      </div>
    </dl>
  );
}

/** Max Output's and Best Skill Fit's smallest skill margins, side by side. */
function MarginComparison({ margins, current }: { margins: SkillMarginComparison; current: "maxOutput" | "bestSkillFit" }) {
  const cell = (label: string, value: number | null, isCurrent: boolean) => (
    <div className={`min-w-0 rounded px-2 py-1 ${isCurrent ? "bg-gray-100 dark:bg-gray-800" : ""}`}>
      <dt className="text-[11px] text-gray-500 dark:text-gray-400">{label}{isCurrent ? " (this)" : ""}</dt>
      <dd className="font-semibold">{formatKpi("minSkillMargin", value)}</dd>
    </div>
  );
  const outcome = margins.outcome === "improved" ? { text: "Improved", cls: STATUS_BADGE.meets }
    : margins.outcome === "same" ? { text: "No improvement", cls: STATUS_BADGE.noTarget }
    : margins.outcome === "lower" ? { text: "Lower", cls: STATUS_BADGE.below }
    : null;
  return (
    <div className="rounded-md border border-gray-200 p-2 dark:border-gray-700" aria-label="Smallest skill margin comparison">
      <div className="mb-1 flex items-center justify-between gap-2">
        <span className="text-xs text-gray-500 dark:text-gray-400">{KPI_DEFINITIONS.minSkillMargin.label}</span>
        {outcome && <span className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${outcome.cls}`}>{outcome.text}</span>}
      </div>
      <dl className="grid grid-cols-2 gap-2">
        {cell("Maximum Output", margins.maxOutput, current === "maxOutput")}
        {cell("Best Skill Fit", margins.bestSkillFit, current === "bestSkillFit")}
      </dl>
    </div>
  );
}

/** Plain-language result of Best Skill Fit against Max Output's smallest skill margin. */
function marginResult(margins: SkillMarginComparison): { tone: "ok" | "warn"; text: string } | null {
  const best = formatKpi("minSkillMargin", margins.bestSkillFit);
  const max = formatKpi("minSkillMargin", margins.maxOutput);
  switch (margins.outcome) {
    case "improved":
      return { tone: "ok", text: `Improved: smallest skill margin ${max} → ${best}.` };
    case "same":
      return { tone: "warn", text: `No improvement: smallest skill margin stays ${best}; no safer assignment within the allowed output loss.` };
    case "lower":
      return { tone: "warn", text: `No improvement: smallest skill margin ${best} is below Maximum Output's ${max}.` };
    default:
      return null;
  }
}

/** One AI Suggest alternative. Every number is an engine value, rounded for display only. */
/** "Manpower policy: 21 people · within 19–21 people (Planned MP 20 ± 5 %)". */
function ManpowerLine({ people, range }: { people: number; range: ManpowerRange }) {
  const status = manpowerStatus(people, range);
  const cls = status === "within" ? STATUS_BADGE.meets : STATUS_BADGE.below;
  return (
    <p className="flex flex-wrap items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300">
      <span className="font-semibold">Manpower policy:</span> {people} {people === 1 ? "person" : "people"}
      <span className={`rounded border px-1.5 py-0.5 text-[11px] font-semibold ${cls}`}>{status === "within" ? "Within" : status === "below" ? "Below minimum" : "Above maximum"}</span>
      <span>allowed {describeManpowerRange(range)}</span>
    </p>
  );
}

export default function AlternativeCard({ alt, target, margins = null, manpower = null, canOpen, openDisabledReason, busy, onOpen, actionLabel = "Open on board", targetSource = "step 3" }: Props) {
  const k = alt.evaluation?.metrics.kpis;
  const rows: { key: KpiKey; value: number | null | undefined }[] = k
    ? [
        // Core KPIs only; positions, standard-pace output, IoT history coverage and
        // machine utilisation are in the Compare table. Predicted output is in the target panel.
        { key: "layoutPeople", value: k.layoutPeople },
        { key: "workstations", value: alt.layout?.workstations.length ?? null },
        { key: "predictedBottleneckWorkload", value: k.predictedBottleneckWorkload },
        { key: "predictedLineEfficiencyPct", value: k.predictedLineEfficiencyPct },
        // Balance efficiency and balance loss share a row (engine values: loss = 100 − efficiency).
        { key: "balanceEfficiencyPct", value: k.balanceEfficiencyPct },
        { key: "balancingLossPct", value: k.balancingLossPct },
      ]
    : [];
  const efficiencyFlag = (key: KpiKey, value: number | null | undefined) =>
    (key === "balanceEfficiencyPct" || key === "predictedLineEfficiencyPct") && typeof value === "number" && value > 100;
  const overPlanned = alt.evaluation?.metrics.warnings.find((w) => w.code === "LAYOUT_MP_EXCEEDS_PLANNED") ?? null;
  const overHundred = alt.evaluation?.metrics.warnings.filter((w) => w.code === "EFFICIENCY_ABOVE_100") ?? [];
  // The smallest skill margin is what Best Skill Fit optimises: its card and Max Output's compare the two.
  const showMargins = margins !== null && (alt.objective === "maxOutput" || alt.objective === "bestSkillFit");
  const result = alt.objective === "bestSkillFit" && margins ? marginResult(margins) : null;

  return (
    <article className={`${ui.card} flex flex-col`} aria-label={alt.label}>
      <header className="border-b border-gray-200 px-4 py-3 dark:border-gray-700">
        <h3 className="font-semibold text-gray-900 dark:text-gray-100">{alt.label}</h3>
        <div className="mt-1"><OptimalityBadge alt={alt} /></div>
      </header>

      <div className="flex-1 space-y-3 p-4 text-sm">
        {alt.status === "notRun" ? (
          <p className={`flex gap-2 ${ui.notice.info}`}><Info size={16} className="mt-0.5 shrink-0" aria-hidden /> <span>{alt.reason} Enter it in {targetSource}.</span></p>
        ) : alt.status !== "ok" ? (
          <>
            {/* No feasible layout: the target is still shown, with no predicted output, as Below Target. */}
            {target && <TargetPanel status={targetStatus(alt, target)} targetSource={targetSource} />}
            <p className={`flex gap-2 ${ui.notice.warn}`}><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> {alt.reason}</p>
          </>
        ) : (
          <>
            {target && <TargetPanel status={targetStatus(alt, target)} targetSource={targetSource} />}
            <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
              {rows.map((r) => (
                <div key={r.key} className="min-w-0">
                  <dt className="flex items-center gap-1 text-xs text-gray-500 dark:text-gray-400">
                    {KPI_DEFINITIONS[r.key].label}
                  </dt>
                  <dd className={`font-semibold ${efficiencyFlag(r.key, r.value) ? "text-amber-700 dark:text-amber-300" : ""}`}>
                    {formatKpi(r.key, r.value)}
                    {efficiencyFlag(r.key, r.value) && <AlertTriangle size={12} className="ml-1 inline" aria-label="Above 100 %" />}
                  </dd>
                </div>
              ))}
              {/* Without a comparison (e.g. no Max Output result) Best Skill Fit still shows its own margin. */}
              {!showMargins && alt.objective === "bestSkillFit" && (
                <div className="min-w-0">
                  <dt className="text-xs text-gray-500 dark:text-gray-400">{KPI_DEFINITIONS.minSkillMargin.label}</dt>
                  <dd className="font-semibold">{formatKpi("minSkillMargin", alt.skillFit?.minSkillMargin)}</dd>
                </div>
              )}
            </dl>
            {manpower && k && <ManpowerLine people={k.layoutPeople} range={manpower} />}
            {showMargins && margins && <MarginComparison margins={margins} current={alt.objective as "maxOutput" | "bestSkillFit"} />}
          </>
        )}
        {alt.status === "ok" && (overPlanned || overHundred.length > 0) && (
          <ul className={`space-y-1 text-xs ${ui.notice.warn}`}>
            {overPlanned && <li><AlertTriangle size={12} className="mr-1 inline" aria-hidden />{overPlanned.message}</li>}
            {overHundred.map((w) => <li key={w.message}><AlertTriangle size={12} className="mr-1 inline" aria-hidden />{w.message}</li>)}
          </ul>
        )}
        {/* A card without a layout already states its reason above; no "Method: —" repeat. */}
        {alt.status === "ok" && <OptimalityNote alt={alt} result={result} />}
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
