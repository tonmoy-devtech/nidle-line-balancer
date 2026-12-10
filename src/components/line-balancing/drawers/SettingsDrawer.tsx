// Line settings (Phase 4d-3, plan §3.5). Validation = the 4c wizard rules
// (E2): invalid input is shown inline and not applied; values are never changed.
import Drawer from "./Drawer.tsx";
import NumberField from "../board/NumberField.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { checkSettingField, settingFieldWarning, SETTING_FIELD_DEFS, type SettingField } from "../../../utils/line-balancing/fieldParsing.ts";
import * as ui from "../../common/uiClasses.ts";
import { MAX_EXPECTED_NPT_PCT } from "../../../utils/line-balancing/lineBalancingConstants.ts";
import type { LayoutSettings, SupportMode } from "../../../types/pre-production/lineBalancing.types.ts";
import { describeManpowerRange, manpowerRange } from "../../../utils/line-balancing/manpowerPolicy.ts";

/** Help text for this drawer; order, labels and units come from SETTING_FIELD_DEFS. */
const HELP: Record<SettingField, string> = {
  plannedMP: "Reference manpower: sets CL, UCL/LCL and R.MAN, and the manpower policy range. A whole number; never rounded.",
  targetOutputPerHour: "Optional (empty = none). Used by takt time, Minimum MP and Minimum Manpower (not run without it).",
  targetEfficiencyPct: "More than 0 and at most 100.",
  balanceTolerancePct: "Sets UCL / LCL. At least 0 and below 100.",
  expectedNptPct: `Applied only to predicted output (Q4). 0 to ${MAX_EXPECTED_NPT_PCT} %.`,
};
const FIELDS = SETTING_FIELD_DEFS.map((d) => ({ ...d, help: HELP[d.field] }));

export default function SettingsDrawer() {
  const ed = useLayoutEditor();
  const board = useBoard();
  const s = ed.doc.layout.settings;
  const readOnly = !ed.editable;
  const settingWarnings = ed.evaluation.metrics.warnings.filter((w) => ["INVALID_PLANNED_MP", "INVALID_TOLERANCE", "INVALID_EFFICIENCY", "INVALID_TARGET_OUTPUT", "INVALID_NPT", "UNUSED_PLANNED_MP"].includes(w.code));
  const allowed = manpowerRange(s.plannedMP, ed.doc.rules.manpowerTolerance);
  const policyText = allowed
    ? `Allowed manpower: ${describeManpowerRange(allowed)}. A layout outside it is an error and cannot be approved. ` +
      "The ± allowance is the one chosen beside Planned MP when this layout was created."
    : ed.doc.rules.manpowerTolerance === undefined
      ? "No manpower policy: this layout was saved before the rule, so its headcount is not checked."
      : "Allowed manpower: set a valid Planned MP to see it.";
  const setMode = (mode: SupportMode) => mode !== s.supportMode && board.perform({ kind: "updateSettings", patch: { supportMode: mode } }, `Support mode set to ${mode === "pcs" ? "pieces" : "minutes"}`);
  return (
    <Drawer title="Line settings" subtitle={readOnly ? "Read-only" : "Each change is one undo step. The KPIs recalculate immediately."} onClose={board.closeDrawer}>
      {FIELDS.map(({ field, label, unit, help }) => (
        <NumberField
          key={field}
          id={`setting-${field}`}
          label={label}
          unit={unit}
          value={s[field as keyof LayoutSettings] as number | null}
          parse={(t) => checkSettingField(field, t)}
          readOnly={readOnly}
          onCommit={(v) => board.perform({ kind: "updateSettings", patch: { [field]: v } as Partial<LayoutSettings> }, `${label} set to ${v === null ? "none" : v}`)}
          help={help}
          warn={(t) => settingFieldWarning(field, t)}
        />
      ))}
      <p className={`text-xs ${ui.notice.info}`}>{policyText}</p>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">Support mode</legend>
        {readOnly ? (
          <p>{s.supportMode === "pcs" ? "Pieces" : "Minutes"}</p>
        ) : (
          <div className="flex gap-4 text-sm">
            {(["minutes", "pcs"] as SupportMode[]).map((m) => (
              <label key={m} className="flex items-center gap-1.5">
                <input type="radio" name="support-mode" className="accent-[#7367f0]" checked={s.supportMode === m} onChange={() => setMode(m)} /> {m === "pcs" ? "Pieces" : "Minutes"}
              </label>
            ))}
          </div>
        )}
        <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Switching keeps both the minutes and the pieces values; only which one the engine reads changes.</p>
      </fieldset>
      {settingWarnings.length > 0 && <div className={ui.notice.warn}><ul className="list-disc pl-5 text-xs">{settingWarnings.map((w, i) => <li key={i}>{w.message}</li>)}</ul></div>}
    </Drawer>
  );
}
