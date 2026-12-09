// AI Suggest for a saved layout (Phase 4d-5, plan §5). Runs the 4c worker on
// the document's own snapshot and the editor's current settings (shared with
// the board, D12); an alternative is applied to this draft as ONE undoable
// `replaceLayout` edit, logged as `suggestApplied` (D13, D14). Every number
// shown is an optimizer / engine value.
import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Sparkles } from "lucide-react";
import * as ui from "../../components/common/uiClasses.ts";
import EmptyState from "../../components/common/EmptyState.tsx";
import BoardHeader from "../../components/line-balancing/board/BoardHeader.tsx";
import Dialog from "../../components/line-balancing/board/Dialog.tsx";
import OptimizerProgress from "../../components/line-balancing/suggest/OptimizerProgress.tsx";
import AlternativeCard from "../../components/line-balancing/suggest/AlternativeCard.tsx";
import ComparisonTable from "../../components/line-balancing/suggest/ComparisonTable.tsx";
import LimitingRulePanel from "../../components/line-balancing/suggest/LimitingRulePanel.tsx";
import ExplanationList from "../../components/line-balancing/suggest/ExplanationList.tsx";
import { useLayoutEditor } from "../../contexts/LayoutEditorContext.tsx";
import { resultFreshness } from "../../services/line-balancing/optimizerClient.ts";
import { layoutPath } from "../../utils/app/navigation.ts";
import { formatElapsed } from "../../utils/line-balancing/kpiFormat.ts";
import { minManpowerTarget } from "../../utils/line-balancing/suggestPresentation.ts";
import { suggestBlockers } from "../../utils/line-balancing/layoutReadiness.ts";
import {
  applyRefusal,
  applySummary,
  optimizerInputFromDocument,
  optimizerInputKey,
  savedSuggestBlockers,
  workstationsKey,
} from "../../utils/line-balancing/board/savedSuggest.ts";
import type { LayoutAlternative, OptimizationObjective } from "../../types/pre-production/lineBalancingOptimizer.types.ts";

type Tab = "alternatives" | "compare" | "explanations";

function ApplyDialog({ alt, changedAfterRun, onCancel, onApply }: { alt: LayoutAlternative; changedAfterRun: boolean; onCancel: () => void; onApply: () => void }) {
  const { doc } = useLayoutEditor();
  if (!alt.layout) return null;
  const s = applySummary(doc.layout, alt.layout);
  const lost = [
    s.current.merged > 0 && `${s.current.merged} merged group(s)`,
    s.current.groups > 0 && `${s.current.groups} operation group(s)`,
    s.current.manualSmv > 0 && `${s.current.manualSmv} Manual SMV value(s)`,
    s.current.techDetails > 0 && `technical details on ${s.current.techDetails} workstation(s)`,
  ].filter((x): x is string => typeof x === "string");
  return (
    <Dialog title={`Apply "${alt.label}" to this draft?`} onClose={onCancel}>
      <div className="space-y-2 text-sm">
        <p>
          Replaces the current <b>{s.current.workstations}</b> workstation(s){lost.length > 0 ? <> (with {lost.join(", ")})</> : null} by the alternative&apos;s{" "}
          <b>{s.next.workstations}</b> workstation(s) with <b>{s.next.merged}</b> merged group(s).
          {s.current.supportMode !== "minutes" ? " Support mode becomes minutes." : " Support mode stays minutes."}
        </p>
        <p className="text-xs text-gray-600 dark:text-gray-300">The operations, other settings and stored data are not changed. Your current layout stays in undo history (one Undo restores it); nothing is saved until you save.</p>
        {s.next.plannedMP !== null && s.next.plannedMP !== s.current.plannedMP && (
          <p className={ui.notice.info}>Planned MP becomes <b>{s.next.plannedMP}</b> (was {s.current.plannedMP}), as this alternative was computed with it.</p>
        )}
        {changedAfterRun && (
          <p className={`flex gap-2 ${ui.notice.warn}`}><AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> The workstations were changed after this run; those changes are replaced too (they stay in undo history).</p>
        )}
      </div>
      <div className="mt-4 flex justify-end gap-2">
        <button type="button" className={ui.buttonSecondary} onClick={onCancel}>Cancel</button>
        <button type="button" className={ui.buttonPrimary} onClick={onApply}>Apply to this draft</button>
      </div>
    </Dialog>
  );
}

export default function SuggestResults() {
  const ed = useLayoutEditor();
  const navigate = useNavigate();
  const { doc, suggest } = ed;
  const [tab, setTab] = useState<Tab>("alternatives");
  const [explained, setExplained] = useState<OptimizationObjective>("maxOutput");
  const [applying, setApplying] = useState<LayoutAlternative | null>(null);

  const input = useMemo(() => optimizerInputFromDocument(doc), [doc]);
  const inputKey = useMemo(() => optimizerInputKey(input), [input]);
  const blockers = useMemo(() => savedSuggestBlockers(doc), [doc]);
  const state = suggest.state;
  const running = state.status === "running";
  const freshness = resultFreshness(state, inputKey ?? "");
  const result = state.status === "done" ? state.result : null;
  const target = result && input ? minManpowerTarget(input, result.alternatives) : null;
  const currentWsKey = workstationsKey(doc.layout);
  const s = doc.layout.settings;

  const run = () => {
    if (!input || !inputKey || blockers.length > 0) return;
    suggest.setRunWorkstationsKey(currentWsKey);
    suggest.client.run(input, inputKey, suggestBlockers(doc));
  };

  const applyBlock = (alt: LayoutAlternative): string | null => {
    if (ed.approved) return "This version is approved and cannot be changed. Create a draft to edit it (on the board).";
    if (ed.phone) return "Applying needs a tablet or desktop; results can be viewed here.";
    if (freshness === "stale") return "Settings or stored data changed since this run. Run AI Suggest again before applying.";
    return applyRefusal(doc, alt);
  };

  const apply = (alt: LayoutAlternative) => {
    if (!alt.layout || applyBlock(alt)) return;
    ed.edit({ kind: "replaceLayout", objective: alt.objective, label: alt.label, layout: alt.layout });
    setApplying(null);
    navigate(layoutPath(doc.versionId, "board"));
  };

  return (
    <div className="space-y-6">
      <BoardHeader view="suggest" />

      <section className={`${ui.card} p-4`} aria-label="Inputs summary">
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3 xl:grid-cols-6">
          {[
            ["Planned MP", String(s.plannedMP)],
            ["Target", s.targetOutputPerHour === null ? "empty (Min Manpower uses Max Output's predicted output)" : `${s.targetOutputPerHour} pcs/hr`],
            ["Eff / tol / NPT", `${s.targetEfficiencyPct} / ${s.balanceTolerancePct} / ${s.expectedNptPct} %`],
            ["Operations", String(doc.layout.ob.length)],
            ["Present operators", String(doc.context.operators.filter((o) => o.present).length)],
            ["Data", "this layout's stored snapshot"],
          ].map(([k, v]) => (
            <div key={k} className="min-w-0">
              <dt className="text-xs text-gray-500 dark:text-gray-400">{k}</dt>
              <dd className="truncate font-medium" title={v}>{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
          Uses the current settings (including unsaved changes) and the operators, machines and skills stored with this layout; master data is not re-read.
        </p>
      </section>

      <section aria-labelledby="saved-suggest-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="saved-suggest-heading" className="flex items-center gap-2 text-base font-semibold"><Sparkles size={18} className="text-[#7367f0]" aria-hidden /> AI Suggest</h2>
          <button type="button" className={ui.buttonPrimary} onClick={run} disabled={running || blockers.length > 0}>
            <Sparkles size={14} aria-hidden /> {result || state.status === "cancelled" || state.status === "failed" ? "Run AI Suggest again" : "Run AI Suggest"}
          </button>
        </div>


        {blockers.length > 0 && (
          <div className={ui.notice.warn} role="status">
            <p className="font-semibold">AI Suggest cannot run yet:</p>
            <ul className="list-disc pl-5">{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          </div>
        )}
        {(ed.approved || ed.phone) && (
          <p className={ui.notice.info}>{ed.approved ? "This version is approved: you can run and compare, but applying needs a draft." : "On a phone you can run and compare; applying needs a tablet or desktop."}</p>
        )}

        <OptimizerProgress state={state} onCancel={() => suggest.client.cancel()} onRetry={run} />

        {state.status === "idle" && blockers.length === 0 && (
          <EmptyState icon={Sparkles} title="No AI Suggest run yet" message="Run AI Suggest to get three alternatives for this layout: Maximum Production Output, Minimum Manpower and Best Skill Fit / Lowest Risk." />
        )}

        {result && (
          <>
            {freshness === "stale" && (
              <p className={`flex gap-2 ${ui.notice.warn}`} role="alert">
                <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden /> Settings or stored data changed since this run. These results are out of date and cannot be applied. Run AI Suggest again.
              </p>
            )}
            {result.alternatives.every((a) => a.status !== "ok") && (
              <p className={ui.notice.error} role="alert">No objective found a feasible layout. Check the reasons below or adjust the settings on the board.</p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div role="tablist" aria-label="AI Suggest results" className="inline-flex rounded-md border border-gray-200 p-0.5 dark:border-gray-700">
                {([["alternatives", "Alternatives"], ["compare", "Compare & rules"], ["explanations", "Explanations"]] as [Tab, string][]).map(([t, label]) => (
                  <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)}
                    className={`rounded px-3 py-1 text-sm ${tab === t ? "bg-[#7367f0] text-white" : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"}`}>
                    {label}
                  </button>
                ))}
              </div>
              {state.status === "done" && <span className="text-xs text-gray-500 dark:text-gray-400">Computed in {formatElapsed(state.elapsedMs)}</span>}
            </div>

            {tab === "alternatives" && (
              <>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {result.alternatives.map((alt) => {
                    const block = applyBlock(alt);
                    return (
                      <AlternativeCard
                        key={alt.objective}
                        alt={alt}
                        target={alt.objective === "minManpower" ? target : null}
                        canOpen={block === null}
                        openDisabledReason={block}
                        busy={false}
                        onOpen={() => setApplying(alt)}
                        actionLabel="Apply to this draft…"
                        targetSource="Settings on the board"
                      />
                    );
                  })}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400">Applying replaces this draft&apos;s workstations in one undoable step. Approved versions are never changed.</p>
              </>
            )}
            {tab === "compare" && (
              <div className="space-y-4">
                <div className={`${ui.card} py-2`}><ComparisonTable rows={result.comparison} alternatives={result.alternatives} /></div>
                <LimitingRulePanel sensitivity={result.ruleSensitivity} whereToChange="a new layout (New layout wizard, step 3: Rules used); a saved layout keeps the rules it was created with" />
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

      {applying && (
        <ApplyDialog
          alt={applying}
          changedAfterRun={suggest.runWorkstationsKey !== null && suggest.runWorkstationsKey !== currentWsKey}
          onCancel={() => setApplying(null)}
          onApply={() => apply(applying)}
        />
      )}
    </div>
  );
}
