import { useState } from "react";
import { AlertTriangle, FilePlus2, Rows3, Sparkles } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import Spinner from "../../common/Spinner.tsx";
import EmptyState from "../../common/EmptyState.tsx";
import OptimizerProgress from "../suggest/OptimizerProgress.tsx";
import AlternativeCard from "../suggest/AlternativeCard.tsx";
import NoResultBanner from "../suggest/NoResultBanner.tsx";
import ComparisonTable from "../suggest/ComparisonTable.tsx";
import ExplanationList from "../suggest/ExplanationList.tsx";
import { formatElapsed } from "../../../utils/line-balancing/kpiFormat.ts";
import { manpowerRange, tolerancePctText } from "../../../utils/line-balancing/manpowerPolicy.ts";
import { minManpowerTarget, skillMarginComparison, suggestManpowerRange } from "../../../utils/line-balancing/suggestPresentation.ts";
import { resultFreshness, type OptimizerState } from "../../../services/line-balancing/optimizerClient.ts";
import { nameError, type WizardDerived, type WizardState } from "../../../utils/line-balancing/wizard/wizardState.ts";
import type { WizardSource } from "../../../utils/line-balancing/wizard/wizardDocument.ts";
import type { MasterData } from "../../../services/line-balancing/masterData.service.ts";
import type { OptimizationObjective } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

type Tab = "alternatives" | "compare" | "explanations";

interface Props {
  master: MasterData;
  state: WizardState;
  derived: WizardDerived;
  optimizer: OptimizerState;
  onRun: () => void;
  onCancel: () => void;
  onCreate: (source: WizardSource) => void;
  saving: boolean;
  saveError: string | null;
}

export default function StartStep({ master, state, derived, optimizer, onRun, onCancel, onCreate, saving, saveError }: Props) {
  const [tab, setTab] = useState<Tab>("alternatives");
  const [explained, setExplained] = useState<OptimizationObjective>("maxOutput");
  const style = master.styles.find((s) => s.id === state.styleId);
  const line = master.lines.find((l) => l.id === state.lineId);
  const blockers = derived.suggestBlockers;
  const running = optimizer.status === "running";
  const freshness = resultFreshness(optimizer, derived.inputKey ?? "");
  const result = optimizer.status === "done" ? optimizer.result : null;
  const nameProblem = nameError(state);
  const openBlock = freshness === "stale"
    ? "Inputs changed since this run. Run AI Suggest again before opening a result."
    : nameProblem ? `${nameProblem} (step 1)` : null;
  const target = result && derived.input ? minManpowerTarget(derived.input) : null;
  const margins = result ? skillMarginComparison(result.alternatives) : null;
  const manpower = result && derived.input ? suggestManpowerRange(derived.input) : null;
  const overrideCount = Object.keys(state.overrides.attendance).length + Object.keys(state.overrides.machines).length;
  const s = derived.settingsValidation.settings;
  // Planned MP ± manpower allowance, as typed in step 3 (e.g. "19–21, ± 5 %").
  const range = derived.rulesValidation.errors.manpowerTolerance || !s ? null : manpowerRange(s.plannedMP, derived.rulesValidation.rules.manpowerTolerance);
  const allowedNow = range ? `${range.min === range.max ? range.min : `${range.min}–${range.max}`}, ± ${tolerancePctText(range.tolerance)}` : null;

  return (
    <div className="space-y-6">
      <section className={`${ui.card} p-4`} aria-label="Inputs summary">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4 xl:grid-cols-8">
          {[
            ["Style", style ? `${style.item} (${style.styleNo})` : "—"],
            ["Line", line?.name ?? "—"],
            ["Name", state.name || "—"],
            ["Planned MP", state.settings.plannedMP ? `${state.settings.plannedMP}${allowedNow ? ` (allowed ${allowedNow})` : ""}` : "—"],
            ["Target", state.settings.targetOutputPerHour.trim() === "" ? "empty (Minimum Manpower is not run)" : `${state.settings.targetOutputPerHour} pcs/hr`],
            ["Eff / tol / NPT", s ? `${s.targetEfficiencyPct} / ${s.balanceTolerancePct} / ${s.expectedNptPct} %` : "invalid"],
            ["Present operators", derived.input ? String(derived.input.operators.filter((o) => o.present).length) : "—"],
            ["Overrides", overrideCount === 0 ? "none" : `${overrideCount} (this layout only)`],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-gray-500 dark:text-gray-400">{k}</dt>
              <dd className="truncate font-medium" title={v}>{v}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section aria-labelledby="ai-suggest-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="ai-suggest-heading" className="flex items-center gap-2 text-base font-semibold"><Sparkles size={18} className="text-[#7367f0]" aria-hidden /> AI Suggest</h2>
          <button type="button" className={ui.buttonPrimary} onClick={onRun} disabled={running || blockers.length > 0 || saving}>
            <Sparkles size={14} aria-hidden /> {result || optimizer.status === "cancelled" || optimizer.status === "failed" ? "Run AI Suggest again" : "Run AI Suggest"}
          </button>
        </div>

        {blockers.length > 0 && (
          <div className={ui.notice.warn} role="status">
            <p className="font-semibold">AI Suggest cannot run yet:</p>
            <ul className="list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          </div>
        )}

        <OptimizerProgress state={optimizer} onCancel={onCancel} onRetry={onRun} />

        {optimizer.status === "idle" && blockers.length === 0 && (
          <EmptyState icon={Sparkles} title="No AI Suggest run yet" message="Run AI Suggest to get three alternatives: Maximum Production Output, Minimum Manpower and Best Skill Fit / Lowest Risk." />
        )}

        {result && (
          <>
            {freshness === "stale" && (
              <p className={`flex gap-2 ${ui.notice.warn}`} role="alert">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> Inputs changed since this run. These results are out of date and cannot be opened. Run AI Suggest again.
              </p>
            )}
            <NoResultBanner alternatives={result.alternatives} otherwise="You can also adjust the operations or resources in steps 2–3, or start manually." />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="tablist" aria-label="AI Suggest results" className="inline-flex rounded-md border border-gray-200 p-0.5 dark:border-gray-700">
                {([["alternatives", "Alternatives"], ["compare", "Compare"], ["explanations", "Explanations"]] as [Tab, string][]).map(([t, label]) => (
                  <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                    className={`rounded px-3 py-1 text-sm ${tab === t ? "bg-[#7367f0] text-white" : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {optimizer.status === "done" && <span className="text-xs text-gray-500 dark:text-gray-400">Computed in {formatElapsed(optimizer.elapsedMs)}</span>}
            </div>

            {tab === "alternatives" && (
              <>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {result.alternatives.map((alt) => (
                    <AlternativeCard
                      key={alt.objective}
                      alt={alt}
                      target={target}
                      margins={margins}
                      manpower={manpower}
                      canOpen={freshness === "current" && !nameProblem}
                      openDisabledReason={openBlock}
                      busy={saving}
                      onOpen={() => onCreate({ kind: "alternative", alternative: alt })}
                    />
                  ))}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">Opening an alternative saves it as draft v1 of a new layout. The other alternatives are not saved.</p>
              </>
            )}
            {tab === "compare" && (
              <div className="space-y-4">
                <div className={`${ui.card} py-2`}><ComparisonTable rows={result.comparison} alternatives={result.alternatives} /></div>
              </div>
            )}
            {tab === "explanations" && (
              <div className={`${ui.card} space-y-3 p-4`}>
                <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Alternative to explain">
                  {result.alternatives.map((a) => (
                    <button key={a.objective} type="button" role="radio" aria-checked={explained === a.objective} onClick={() => setExplained(a.objective)}
                      className={`rounded-md border px-3 py-1 text-sm ${explained === a.objective ? "border-[#7367f0] bg-[#7367f0]/10" : "border-gray-200 dark:border-gray-700"}`}>
                      {a.label}
                    </button>
                  ))}
                </div>
                {(() => {
                  const alt = result.alternatives.find((a) => a.objective === explained);
                  if (!alt) return null;
                  return alt.status === "ok" ? <ExplanationList explanations={alt.explanations} /> : <p className={ui.notice.warn}>{alt.reason}</p>;
                })()}
              </div>
            )}
          </>
        )}
      </section>

      <section className={ui.card} aria-labelledby="manual-heading">
        <div className={ui.cardHeader}>
          <h2 id="manual-heading" className="text-sm font-semibold">Or start manually</h2>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2">
          <button type="button" className={`${ui.buttonSecondary} justify-start py-3`} disabled={saving || !derived.input || !!nameProblem} onClick={() => onCreate({ kind: "manual", manualKind: "blank" })}>
            <FilePlus2 size={16} aria-hidden /> <span className="text-left"><b>Blank layout</b><br /><span className="text-xs font-normal">No workstations yet.</span></span>
          </button>
          <button type="button" className={`${ui.buttonSecondary} justify-start py-3`} disabled={saving || !derived.input || !!nameProblem || !derived.precedence?.graph.topologicalOrder} onClick={() => onCreate({ kind: "manual", manualKind: "onePerWorkstation" })}>
            <Rows3 size={16} aria-hidden /> <span className="text-left"><b>One operation per workstation</b><br /><span className="text-xs font-normal">In flow order; operators left empty.</span></span>
          </button>
        </div>
        {saving && <p className="flex items-center gap-2 px-4 pb-3 text-xs font-medium text-[#7367f0]" role="status"><Spinner size="xs" /> Creating the layout…</p>}
        {(!derived.input || nameProblem) && <p className="px-4 pb-3 text-xs text-gray-500 dark:text-gray-400">Complete steps 1–3 to start manually.</p>}
      </section>

      {saveError && <p className={ui.notice.error} role="alert">The layout was not saved: {saveError}</p>}
    </div>
  );
}
