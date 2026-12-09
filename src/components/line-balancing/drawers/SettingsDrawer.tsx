// Line settings (Phase 4d-3, plan §3.5). Validation = the 4c wizard rules
// (E2): invalid input is shown inline and not applied; values are never changed.
import Drawer from "./Drawer.tsx";
import NumberField from "../board/NumberField.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { checkSettingField, type SettingField } from "../../../utils/line-balancing/fieldParsing.ts";
import * as ui from "../../common/uiClasses.ts";
import { MAX_EXPECTED_NPT_PCT } from "../../../utils/line-balancing/lineBalancingConstants.ts";
import type { LayoutSettings, SupportMode } from "../../../types/pre-production/lineBalancing.types.ts";

const FIELDS: { field: SettingField; label: string; unit: string; help: string }[] = [
  { field: "plannedMP", label: "Planned MP", unit: "persons", help: "Sets CL, UCL/LCL and R.MAN. A whole number; never rounded." },
  { field: "targetOutputPerHour", label: "Target output", unit: "pcs/hr", help: "Optional (empty = none). Used by takt time and Minimum MP." },
  { field: "targetEfficiencyPct", label: "Target efficiency", unit: "%", help: "More than 0 and at most 100." },
  { field: "balanceTolerancePct", label: "Balance tolerance", unit: "%", help: "Sets UCL / LCL. At least 0 and below 100." },
  { field: "expectedNptPct", label: "Expected NPT", unit: "%", help: `Applied only to predicted output (Q4). 0 to ${MAX_EXPECTED_NPT_PCT} %.` },
];

export default function SettingsDrawer() {
  const ed = useLayoutEditor();
  const board = useBoard();
  const s = ed.doc.layout.settings;
  const readOnly = !ed.editable;
  const settingWarnings = ed.evaluation.metrics.warnings.filter((w) => ["INVALID_PLANNED_MP", "INVALID_TOLERANCE", "INVALID_EFFICIENCY", "INVALID_TARGET_OUTPUT", "INVALID_NPT", "UNUSED_PLANNED_MP"].includes(w.code));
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
        />
      ))}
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
