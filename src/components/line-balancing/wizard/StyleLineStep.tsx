import type { Dispatch } from "react";
import { Shirt } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import { formatNumber, KPI_DEFINITIONS } from "../../../utils/line-balancing/kpiFormat.ts";
import { nameError, type WizardAction, type WizardState } from "../../../utils/line-balancing/wizard/wizardState.ts";
import type { MasterData } from "../../../services/line-balancing/masterData.service.ts";

export const defaultLayoutName = (master: MasterData, styleId: string | null, lineId: string | null): string => {
  const style = master.styles.find((s) => s.id === styleId);
  const line = master.lines.find((l) => l.id === lineId);
  return [style?.styleNo, line?.name].filter(Boolean).join(" · ");
};

export default function StyleLineStep({ master, state, dispatch, hasMachineOverrides }: {
  master: MasterData;
  state: WizardState;
  dispatch: Dispatch<WizardAction>;
  hasMachineOverrides: boolean;
}) {
  const nameProblem = state.styleId && state.lineId ? nameError(state) : null;
  const chooseLine = (lineId: string) => {
    if (lineId === state.lineId) return;
    if (hasMachineOverrides && !window.confirm("Changing the line discards the machine counts you changed for the current line. Continue?")) return;
    dispatch({ type: "setLine", lineId, defaultName: defaultLayoutName(master, state.styleId, lineId) });
  };
  return (
    <div className="space-y-6">
      <section className={ui.card} aria-labelledby="style-heading">
        <div className={ui.cardHeader}>
          <h2 id="style-heading" className="text-sm font-semibold">Style</h2>
        </div>
        <div className="grid gap-3 p-4 sm:grid-cols-2 xl:grid-cols-3" role="radiogroup" aria-label="Style">
          {master.styles.map((s) => {
            const selected = s.id === state.styleId;
            return (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => dispatch({ type: "setStyle", styleId: s.id, defaultName: defaultLayoutName(master, s.id, state.lineId) })}
                className={`flex items-start gap-3 rounded-md border p-3 text-left text-sm ${selected ? "border-[#7367f0] bg-[#7367f0]/10" : "border-gray-200 hover:bg-gray-50 dark:border-gray-700 dark:hover:bg-[#232c3d]"}`}
              >
                <Shirt size={18} className="mt-0.5 shrink-0 text-[#7367f0]" aria-hidden />
                <span className="min-w-0">
                  <span className="block font-semibold text-gray-900 dark:text-gray-100">{s.item}</span>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">{s.styleNo} · {s.buyer}</span>
                  <span className="mt-1 block text-xs text-gray-600 dark:text-gray-300">{s.operationCount} operations · Style SMV {formatNumber(s.styleSmv, 2)} {KPI_DEFINITIONS.styleSmv.unit}</span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className={ui.card} aria-labelledby="line-heading">
        <div className={ui.cardHeader}>
          <h2 id="line-heading" className="text-sm font-semibold">Production line and name</h2>
        </div>
        <div className="grid gap-4 p-4 md:grid-cols-2">
          <div>
            <label className={ui.label} htmlFor="wizard-line">Line</label>
            <select id="wizard-line" className={ui.input} value={state.lineId ?? ""} onChange={(e) => chooseLine(e.target.value)}>
              <option value="" disabled>Choose a line…</option>
              {master.lines.map((l) => (
                <option key={l.id} value={l.id}>{l.name} — {l.unit}</option>
              ))}
            </select>
          </div>
          <div>
            <label className={ui.label} htmlFor="wizard-name">Layout name</label>
            <input
              id="wizard-name"
              className={`${ui.input} ${nameProblem ? ui.inputError : ""}`}
              value={state.name}
              onChange={(e) => dispatch({ type: "setName", name: e.target.value })}
              aria-invalid={!!nameProblem}
              aria-describedby={nameProblem ? "wizard-name-error" : undefined}
              placeholder="Style no · line"
            />
            {nameProblem && <p id="wizard-name-error" className={ui.fieldError}>{nameProblem}</p>}
          </div>
        </div>
      </section>
    </div>
  );
}
