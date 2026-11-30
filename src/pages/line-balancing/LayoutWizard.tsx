// New layout wizard (Phase 4c): 1 Style & line · 2 Operations · 3 Resources · 4 Start.
// All state is the pure wizardReducer; everything shown is derived from it with
// engine functions (deriveWizard). Nothing is saved until step 4.
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { useBlocker, useNavigate } from "react-router-dom";
import { ArrowLeft, ArrowRight, Loader2 } from "lucide-react";
import PageHeader from "../../components/common/PageHeader.tsx";
import * as ui from "../../components/common/uiClasses.ts";
import WizardStepper from "../../components/line-balancing/wizard/WizardStepper.tsx";
import StyleLineStep from "../../components/line-balancing/wizard/StyleLineStep.tsx";
import OperationsStep from "../../components/line-balancing/wizard/OperationsStep.tsx";
import ResourcesStep from "../../components/line-balancing/wizard/ResourcesStep.tsx";
import StartStep from "../../components/line-balancing/wizard/StartStep.tsx";
import { layoutPath, ROUTES } from "../../utils/app/navigation.ts";
import { useOptimizerWorker } from "../../hooks/useOptimizerWorker.ts";
import { browserLayoutService, randomId } from "../../services/line-balancing/layoutDocument.service.ts";
import { buildWizardDocument, type WizardSource } from "../../utils/line-balancing/wizard/wizardDocument.ts";
import { loadMasterData, type MasterData } from "../../services/line-balancing/masterData.service.ts";
import { canEnterStep, deriveWizard, initialWizardState, plannedMpMissing, wizardReducer, type WizardStep } from "../../utils/line-balancing/wizard/wizardState.ts";

export default function LayoutWizard() {
  const [master, setMaster] = useState<MasterData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [state, dispatch] = useReducer(wizardReducer, undefined, initialWizardState);

  useEffect(() => {
    let alive = true;
    loadMasterData()
      .then((m) => alive && setMaster(m))
      .catch((e: unknown) => alive && setLoadError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const derived = useMemo(() => (master ? deriveWizard(master.dataset, state) : null), [master, state]);
  // Planned MP is required before Start: stay on (or return to) Resources with a warning.
  const [plannedMpAlert, setPlannedMpAlert] = useState(false);
  const go = (step: WizardStep) => {
    if (!canEnterStep(state, step)) return;
    if (step === 3 && plannedMpMissing(state)) {
      setPlannedMpAlert(true);
      if (state.step !== 2) dispatch({ type: "goTo", step: 2 });
      setTimeout(() => document.getElementById("setting-plannedMP")?.focus(), 0);
      return;
    }
    dispatch({ type: "goTo", step });
  };
  const { state: optimizer, client } = useOptimizerWorker();
  const service = useMemo(() => browserLayoutService(), []);
  const navigate = useNavigate();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Leave guard: entered inputs or results are not saved until step 4.
  const finished = useRef(false);
  const dirty = state.styleId !== null || state.lineId !== null || optimizer.status !== "idle";
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !finished.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("Leave the new-layout wizard? Your inputs and AI Suggest results are not saved.")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const run = useCallback(() => {
    if (!derived?.input || !derived.inputKey || derived.suggestBlockers.length > 0) return;
    setSaveError(null);
    client.run(derived.input, derived.inputKey);
  }, [client, derived]);

  const create = useCallback(async (source: WizardSource) => {
    if (!master || !derived) return;
    setSaveError(null);
    const versionId = randomId();
    const built = buildWizardDocument({ dataset: master.dataset, state, derived, source, ids: { layoutId: randomId(), versionId }, at: new Date().toISOString() });
    if (!built.ok) return setSaveError(built.reason);
    setSaving(true);
    const saved = await service.create(built.doc);
    setSaving(false);
    if (!saved.ok) return setSaveError(saved.error.message);
    finished.current = true;
    client.reset();
    navigate(layoutPath(versionId, "board"), { state: { createdFrom: source.kind === "alternative" ? source.alternative.label : source.manualKind } });
  }, [client, derived, master, navigate, service, state]);

  if (loadError) return <p className={ui.notice.error} role="alert">Master data could not be loaded: {loadError}</p>;
  if (!master || !derived) {
    return (
      <p className="flex items-center gap-2 py-16 text-sm text-gray-500" role="status">
        <Loader2 size={16} className="animate-spin" aria-hidden /> Loading master data…
      </p>
    );
  }

  const style = master.dataset.styles.find((s) => s.id === state.styleId);
  const next = Math.min(3, state.step + 1) as WizardStep;
  const prev = Math.max(0, state.step - 1) as WizardStep;

  return (
    <>
      <PageHeader title={ROUTES.newLayout.title} description={ROUTES.newLayout.description} />
      <WizardStepper step={state.step} canEnter={(s) => canEnterStep(state, s)} onSelect={go} />

      {state.step === 0 && <StyleLineStep master={master} state={state} dispatch={dispatch} hasMachineOverrides={Object.keys(state.machineText).length > 0} />}
      {state.step === 1 && style && (
        <OperationsStep
          ob={style.ob}
          derived={derived}
          summary={master.styles.find((s) => s.id === style.id)}
          lineName={master.lines.find((l) => l.id === state.lineId)?.name}
        />
      )}
      {state.step === 2 && <ResourcesStep master={master} state={state} derived={derived} dispatch={dispatch} plannedMpAlert={plannedMpAlert && plannedMpMissing(state)} />}
      {state.step === 3 && (
        <StartStep master={master} state={state} derived={derived} optimizer={optimizer} onRun={run} onCancel={() => client.cancel()} onCreate={(s) => void create(s)} saving={saving} saveError={saveError} />
      )}

      <div className="mt-6 flex flex-wrap justify-between gap-2">
        <button type="button" className={ui.buttonSecondary} onClick={() => go(prev)} disabled={state.step === 0}>
          <ArrowLeft size={14} aria-hidden /> Back
        </button>
        {state.step < 3 && (
          <button type="button" className={ui.buttonPrimary} onClick={() => go(next)} disabled={!canEnterStep(state, next)}>
            Next: {["Operations", "Resources", "Start"][state.step]} <ArrowRight size={14} aria-hidden />
          </button>
        )}
      </div>
    </>
  );
}
