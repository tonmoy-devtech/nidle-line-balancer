import { useMemo, useState, type Dispatch } from "react";
import { AlertTriangle, ChevronRight, Info, RotateCcw, Search } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import ProvisionalBadge from "../../common/ProvisionalBadge.tsx";
import { formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import { minimumManpower } from "../../../utils/line-balancing/lineBalancingCalculations.ts";
import { MAX_EXPECTED_NPT_PCT } from "../../../utils/line-balancing/lineBalancingConstants.ts";
import { SETTING_FIELD_DEFS } from "../../../utils/line-balancing/fieldParsing.ts";
import type { MasterData } from "../../../services/line-balancing/masterData.service.ts";
import type { SettingField, WizardAction, WizardDerived, WizardState } from "../../../utils/line-balancing/wizard/wizardState.ts";
import { defaultRuleText, type FlagRuleField, type NumericRuleField } from "../../../utils/line-balancing/wizard/ruleOverrides.ts";

const RULE_FIELDS: { field: NumericRuleField; label: string; hint: string }[] = [
  { field: "minSkillPerformance", label: "Minimum machine skill", hint: "Ratio of standard (0.70 = 70 %)." },
  { field: "maxOperationsPerWorkstation", label: "Max operations per WS", hint: "Assigned and support together." },
  { field: "maxPartsPerWorkstation", label: "Max parts per WS", hint: "Distinct garment parts." },
  { field: "bestFitAllowedOutputLoss", label: "Best Skill Fit output loss", hint: "Share of Max Output (0.05 = 5 %)." },
];

const FLAG_FIELDS: { field: FlagRuleField; label: string; hint: string }[] = [
  { field: "enforceTraining", label: "Enforce training-required operations", hint: "A TR operation only goes to an operator trained for it." },
  { field: "allowMissingSkill", label: "Allow operators without a skill record", hint: "Off: an operator with no skill record for a station's machine is an error. Same rule on the board and in AI Suggest." },
];

/** Wizard hints; order, labels and units come from SETTING_FIELD_DEFS. Only Planned MP is required. */
const HINTS: Partial<Record<SettingField, string>> = {
  plannedMP: "Required. Operators for Maximum Output and Best Skill Fit. A whole number; never rounded.",
  targetOutputPerHour: "Required for Minimum Manpower (it is not run without one). Also sets takt time.",
  expectedNptPct: `Applied only to predicted output. 0 to ${MAX_EXPECTED_NPT_PCT} %.`,
};
const FIELDS = SETTING_FIELD_DEFS.map((d) => ({ ...d, hint: HINTS[d.field], required: d.field === "plannedMP" }));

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
  const rulesNeedAttention = derived.rulesValidation.changed || Object.keys(derived.rulesValidation.errors).length > 0;
  const [filter, setFilter] = useState("");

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
          <span>{f5 === null ? "Minimum MP: set a valid target to see it" : <>Minimum MP (at target efficiency): <b>{f5}</b></>}</span>
          <span>Support mode: minutes (AI Suggest layouts always use minutes; change it on the board)</span>
        </div>
      </section>

      {/* Advanced (simplification): collapsed by default; opens by itself when a rule is changed or invalid. */}
      <details className={`${ui.card} group`} open={rulesNeedAttention} aria-labelledby="rules-heading">
        <summary className={`${ui.cardHeader} cursor-pointer list-none [&::-webkit-details-marker]:hidden`}>
          <h2 id="rules-heading" className="flex items-center gap-2 text-sm font-semibold">
            <ChevronRight size={14} className="transition-transform group-open:rotate-90" aria-hidden /> Advanced: rules used <ProvisionalBadge />
          </h2>
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400">
            {derived.rulesValidation.changed ? <span className={ui.changedBadge}>Changed for this run</span> : <span>Defaults</span>}
            <button
              type="button"
              className={ui.buttonSecondary}
              onClick={(e) => { e.preventDefault(); dispatch({ type: "resetRules" }); }}
              disabled={!derived.rulesValidation.changed && Object.keys(state.ruleOverrides.text).length === 0}
            >
              <RotateCcw size={12} aria-hidden /> Defaults
            </button>
          </div>
        </summary>
        <p className="px-4 pt-3 text-xs text-gray-600 dark:text-gray-300">
          These rules are provisional (awaiting business confirmation). Changes apply to this run only: AI Suggest uses them and the new layout keeps them, so the board checks it with the same rules.
          After a run, <b>Compare &amp; rules</b> shows which rule limits balance efficiency, when one does.
        </p>
        <div className="grid gap-4 p-4 sm:grid-cols-2 lg:grid-cols-4">
          {RULE_FIELDS.map(({ field, label, hint }) => {
            const err = derived.rulesValidation.errors[field];
            const changed = field in state.ruleOverrides.text;
            return (
              <div key={field}>
                <label className={ui.label} htmlFor={`rule-${field}`}>{label} {changed && <span className={ui.changedBadge}>Changed</span>}</label>
                <input
                  id={`rule-${field}`}
                  inputMode="decimal"
                  className={`${ui.input} ${err ? ui.inputError : ""}`}
                  value={state.ruleOverrides.text[field] ?? defaultRuleText(field)}
                  onChange={(e) => dispatch({ type: "setRuleText", field, text: e.target.value })}
                  aria-invalid={!!err}
                  aria-describedby={`rule-${field}-help`}
                />
                <p id={`rule-${field}-help`} className={err ? ui.fieldError : "mt-1 text-xs text-gray-500 dark:text-gray-400"}>{err ?? `${hint} Default ${defaultRuleText(field)}.`}</p>
              </div>
            );
          })}
          {FLAG_FIELDS.map(({ field, label, hint }) => {
            const value = derived.rulesValidation.rules[field] ?? false;
            const changed = field in state.ruleOverrides.flags;
            return (
              <div key={field} className="sm:col-span-2">
                <label className="flex items-start gap-2 text-sm">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 accent-[#7367f0]" checked={value} onChange={(e) => dispatch({ type: "setRuleFlag", field, value: e.target.checked })} />
                  <span><span className="font-medium">{label}</span> {changed && <span className={ui.changedBadge}>Changed</span>}<span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span></span>
                </label>
              </div>
            );
          })}
        </div>
        <p className="border-t border-gray-100 px-4 py-2 text-xs text-gray-500 dark:border-gray-800 dark:text-gray-400">
          Assembly-chain part names: {derived.rules.assemblyPartNames.join(", ")} (fixed until the business confirms them).
        </p>
      </details>

      <div>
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

      </div>
    </div>
  );
}
