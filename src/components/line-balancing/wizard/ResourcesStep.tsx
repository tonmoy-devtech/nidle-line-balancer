import { useMemo, useState, type Dispatch } from "react";
import { AlertTriangle, Info, Search } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import ProvisionalBadge from "../../common/ProvisionalBadge.tsx";
import { formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import { minimumManpower } from "../../../utils/line-balancing/lineBalancingCalculations.ts";
import { lineInventory, type MasterData } from "../../../services/line-balancing/masterData.service.ts";
import type { SettingField, WizardAction, WizardDerived, WizardState } from "../../../utils/line-balancing/wizard/wizardState.ts";
import { describeDefaultRules } from "../../../utils/app/provisionalRuleCatalog.ts";

const FIELDS: { field: SettingField; label: string; unit: string; hint?: string; required?: boolean }[] = [
  { field: "plannedMP", label: "Planned MP", unit: "persons", hint: "Required. Operators for Maximum Output and Best Skill Fit. A whole number; never rounded.", required: true },
  { field: "targetOutputPerHour", label: "Target output", unit: "pcs/hr", hint: "Optional. Used by Minimum Manpower; if empty, it targets Maximum Output's predicted output." },
  { field: "targetEfficiencyPct", label: "Target efficiency", unit: "%" },
  { field: "balanceTolerancePct", label: "Balance tolerance", unit: "%" },
  { field: "expectedNptPct", label: "Expected NPT", unit: "%", hint: "Applied only to predicted output (approved rule Q4)." },
];

export default function ResourcesStep({ master, state, derived, dispatch, plannedMpAlert = false }: {
  master: MasterData;
  state: WizardState;
  derived: WizardDerived;
  dispatch: Dispatch<WizardAction>;
  /** Shown after trying to continue without a Planned MP. */
  plannedMpAlert?: boolean;
}) {
  const { dataset } = master;
  const style = master.styles.find((s) => s.id === state.styleId);
  const errors = derived.settingsValidation.errors;
  const [filter, setFilter] = useState("");

  const inventory = useMemo(() => (state.lineId ? lineInventory(dataset, state.lineId) : {}), [dataset, state.lineId]);
  const helperTypes = useMemo(() => new Set(dataset.machineTypes.filter((m) => m.isHelper).map((m) => m.code)), [dataset]);
  const neededTypes = useMemo(() => {
    const ob = dataset.styles.find((s) => s.id === state.styleId)?.ob ?? [];
    return new Set(ob.map((o) => o.mcType).filter((t) => !helperTypes.has(t)));
  }, [dataset, state.styleId, helperTypes]);
  const machineTypes = useMemo(() => [...new Set([...Object.keys(inventory), ...neededTypes])].sort(), [inventory, neededTypes]);

  const skillsByOperator = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const s of dataset.machineSkills) map.set(s.operatorId, [...(map.get(s.operatorId) ?? []), `${s.mcType} ${formatNumber(s.performance, 2)}`]);
    return map;
  }, [dataset]);
  const presentOf = (id: string, master: boolean) => state.overrides.attendance[id] ?? master;
  const presentCount = dataset.operators.filter((o) => presentOf(o.id, o.present)).length;
  const operators = dataset.operators.filter((o) => `${o.id} ${o.name}`.toLowerCase().includes(filter.trim().toLowerCase()));

  const typed = derived.settingsValidation.settings;
  const f5 = style && typed && typed.targetOutputPerHour !== null ? minimumManpower(style.styleSmv, typed.targetOutputPerHour, typed.targetEfficiencyPct) : null;

  return (
    <div className="space-y-6">
      <section className={ui.card} aria-labelledby="settings-heading">
        <div className={ui.cardHeader}>
          <h2 id="settings-heading" className="text-sm font-semibold">Settings</h2>
        </div>
        {plannedMpAlert && (
          <p className={`mx-4 mt-4 flex items-start gap-2 ${ui.notice.warn}`} role="alert">
            <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden />
            <span><b>Planned MP is required.</b> Enter the number of persons (a whole number, 1 or more) before continuing to Start.</span>
          </p>
        )}
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {FIELDS.map(({ field, label, unit, hint, required }) => {
            const err = errors[field];
            return (
              <div key={field}>
                <label className={ui.label} htmlFor={`setting-${field}`}>
                  {label} <span className="font-normal text-gray-400">({unit})</span>
                  {required && <span className="text-rose-600 dark:text-rose-400" aria-hidden> *</span>}
                </label>
                <input
                  id={`setting-${field}`}
                  inputMode="decimal"
                  className={`${ui.input} ${err ? ui.inputError : ""}`}
                  value={state.settings[field]}
                  onChange={(e) => dispatch({ type: "setSetting", field, text: e.target.value })}
                  required={required}
                  aria-required={required || undefined}
                  aria-invalid={!!err}
                  aria-describedby={`setting-${field}-help`}
                />
                <p id={`setting-${field}-help`} className={err ? ui.fieldError : "mt-1 text-xs text-gray-500 dark:text-gray-400"}>{err ?? hint ?? ""}</p>
              </div>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-1 border-t border-gray-100 px-4 py-3 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-300">
          <span><Info size={12} className="mr-1 inline" aria-hidden />Reference only:</span>
          <span>Present operators: <b>{presentCount}</b> of {dataset.operators.length}</span>
          <span>{f5 === null ? "Minimum MP (F5): set a valid target to see it" : <>Minimum MP (F5 at target efficiency): <b>{f5}</b></>}</span>
          <span>Support mode: minutes (AI Suggest layouts always use minutes; change it on the board)</span>
        </div>
      </section>

      <section className={ui.card} aria-labelledby="rules-heading">
        <div className={ui.cardHeader}>
          <h2 id="rules-heading" className="flex items-center gap-2 text-sm font-semibold">Rules used <ProvisionalBadge /></h2>
          <span className="text-xs text-gray-500 dark:text-gray-400">Defaults, read-only here</span>
        </div>
        <ul className="grid gap-x-6 gap-y-1 p-4 text-xs text-gray-600 sm:grid-cols-2 dark:text-gray-300">
          {describeDefaultRules().map(({ rule, value }) => <li key={rule.key}><b>{rule.name}:</b> {value}</li>)}
        </ul>
      </section>

      <div className="grid gap-6 xl:grid-cols-[1fr_22rem]">
        <section className={`${ui.card} min-w-0`} aria-labelledby="attendance-heading">
          <div className={ui.cardHeader}>
            <h2 id="attendance-heading" className="text-sm font-semibold">Attendance ({presentCount} present)</h2>
            <label className="relative">
              <span className="sr-only">Find operator</span>
              <Search size={14} className="pointer-events-none absolute left-2 top-2.5 text-gray-400" aria-hidden />
              <input className={`${ui.input} w-48 pl-7`} placeholder="Find operator" value={filter} onChange={(e) => setFilter(e.target.value)} />
            </label>
          </div>
          <div className={`${ui.tableWrap} max-h-96`}>
            <table className="w-full min-w-[560px] text-sm">
              <thead className="sticky top-0 bg-white dark:bg-[#1a2232]">
                <tr>{["Present", "Operator", "Machine skills", "Trained (TR)"].map((h) => <th key={h} className={ui.th} scope="col">{h}</th>)}</tr>
              </thead>
              <tbody>
                {operators.map((o) => {
                  const present = presentOf(o.id, o.present);
                  const changed = o.id in state.overrides.attendance;
                  return (
                    <tr key={o.id} className="border-t border-gray-100 dark:border-gray-800">
                      <td className={ui.td}>
                        <input
                          type="checkbox"
                          className="h-4 w-4 accent-[#7367f0]"
                          checked={present}
                          onChange={(e) => dispatch({ type: "setAttendance", operatorId: o.id, present: e.target.checked, masterPresent: o.present })}
                          aria-label={`${o.name} present`}
                        />
                      </td>
                      <td className={ui.td}>
                        <div className="font-medium">{o.name}</div>
                        <div className="text-xs text-gray-500 dark:text-gray-400">{o.id} {changed && <span className={ui.changedBadge}>Changed</span>}</div>
                      </td>
                      <td className={`${ui.td} text-xs text-gray-600 dark:text-gray-300`}>{(skillsByOperator.get(o.id) ?? []).join(" · ") || "—"}</td>
                      <td className={`${ui.td} text-xs text-gray-600 dark:text-gray-300`}>{o.trainedOperations.length > 0 ? o.trainedOperations.join(", ") : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        <section className={`${ui.card} min-w-0`} aria-labelledby="machines-heading">
          <div className={ui.cardHeader}>
            <h2 id="machines-heading" className="text-sm font-semibold">Machines on this line</h2>
          </div>
          <div className={`${ui.tableWrap} max-h-96`}>
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-white dark:bg-[#1a2232]">
                <tr>{["Type", "Count", "Master"].map((h) => <th key={h} className={ui.th} scope="col">{h}</th>)}</tr>
              </thead>
              <tbody>
                {machineTypes.map((mc) => {
                  const masterCount = inventory[mc] ?? 0;
                  const text = state.machineText[mc] ?? String(masterCount);
                  const err = derived.machineErrors[mc];
                  return (
                    <tr key={mc} className="border-t border-gray-100 dark:border-gray-800">
                      <td className={ui.td}>
                        <span className="font-mono text-xs">{mc}</span>
                        {neededTypes.has(mc) && <span className="ml-1 text-[11px] text-gray-500 dark:text-gray-400">needed</span>}
                        {mc in state.machineText && <span className={`ml-1 ${ui.changedBadge}`}>Changed</span>}
                      </td>
                      <td className={ui.td}>
                        <input
                          className={`${ui.input} w-20 ${err ? ui.inputError : ""}`}
                          inputMode="numeric"
                          value={text}
                          onChange={(e) => dispatch({ type: "setMachineCount", mcType: mc, text: e.target.value, masterCount })}
                          aria-label={`${mc} machines`}
                          aria-invalid={!!err}
                        />
                        {err && <p className={ui.fieldError}>{err}</p>}
                      </td>
                      <td className={`${ui.td} text-gray-500 dark:text-gray-400`}>{masterCount}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
            Changes apply to this layout only and are recorded in its history. Master data is not changed.
          </p>
        </section>
      </div>
    </div>
  );
}
