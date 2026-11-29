// KPI & workload analytics for an open layout (Phase 4e): workload control
// chart, unit load chart, skill heat-map and a settings what-if. Shares the
// editor state with the board (unsaved edits included). Every number is an
// engine value; bar widths are display scaling from utils/analytics.ts.
import { useMemo, useState } from "react";
import { FlaskConical } from "lucide-react";
import * as ui from "../../components/common/uiClasses.ts";
import BoardHeader from "../../components/line-balancing/board/BoardHeader.tsx";
import { useLayoutEditor } from "../../contexts/LayoutEditorContext.tsx";
import { operationWorkloadChart, settingsWhatIf, skillBand, skillMatrix, unitLoadChart, type BarChartModel } from "../../utils/line-balancing/analytics.ts";
import { checkSettingField, type SettingField } from "../../utils/line-balancing/fieldParsing.ts";
import { formatKpi, formatNumber, KPI_DEFINITIONS } from "../../utils/line-balancing/kpiFormat.ts";
import type { LayoutSettings } from "../../types/pre-production/lineBalancing.types.ts";

const STATUS_COLOR = { over: "bg-rose-500", under: "bg-amber-400", within: "bg-emerald-500" } as const;
const STATUS_TEXT = { over: "over UCL", under: "under LCL", within: "within" } as const;
const SKILL_TONE = {
  none: "text-gray-400",
  low: "bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-200",
  below: "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200",
  ok: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-200",
} as const;
const LINE_STYLE = { cl: "border-[#7367f0]", ucl: "border-rose-500 border-dashed", lcl: "border-amber-500 border-dashed" } as const;

function BarChart({ title, unit, model }: { title: string; unit: string; model: BarChartModel }) {
  return (
    <section className={`${ui.card} p-4`} aria-label={title}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
        {unit}. {model.lines.map((l) => `${l.key.toUpperCase()} ${formatNumber(l.value, 3)}`).join(" · ")}. Bar colour and text: over UCL / within / under LCL.
      </p>
      <ul className="space-y-1">
        {model.bars.map((b) => (
          <li key={b.key} className="grid grid-cols-[minmax(0,9rem)_minmax(0,1fr)_4.5rem] items-center gap-2 text-xs sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem]">
            <span className="truncate" title={b.label}>{b.label}</span>
            <span className="relative h-4 rounded bg-gray-100 dark:bg-gray-800">
              <span className={`absolute inset-y-0 left-0 rounded ${b.status ? STATUS_COLOR[b.status] : "bg-gray-400"}`} style={{ width: `${b.pct}%` }} />
              {model.lines.map((l) => <span key={l.key} aria-hidden className={`absolute inset-y-[-2px] border-l-2 ${LINE_STYLE[l.key]}`} style={{ left: `${l.pct}%` }} />)}
            </span>
            <span className="text-right font-mono">{formatNumber(b.value, 3)}{b.status && b.status !== "within" ? <span className="block text-[10px] text-gray-500">{STATUS_TEXT[b.status]}</span> : null}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function SkillHeatMap() {
  const { doc } = useLayoutEditor();
  const m = useMemo(() => skillMatrix(doc), [doc]);
  if (m.operators.length === 0) return <section className={`${ui.card} p-4 text-sm`}>No operators assigned yet.</section>;
  return (
    <section className={`${ui.card} p-4`} aria-label="Skill heat-map">
      <h2 className="text-sm font-semibold">Skill heat-map</h2>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">Machine-skill performance from this layout&apos;s stored data. Outlined cells are the machines the operator works on here; below {m.minSkill} is flagged.</p>
      <div className="overflow-x-auto">
        <table className="text-xs">
          <thead>
            <tr><th scope="col" className="px-2 py-1 text-left">Operator (WS)</th>{m.machines.map((mc) => <th key={mc} scope="col" className="px-2 py-1 font-mono">{mc}</th>)}</tr>
          </thead>
          <tbody>
            {m.operators.map((o) => (
              <tr key={o.id}>
                <th scope="row" className="whitespace-nowrap px-2 py-1 text-left font-normal">{o.name} <span className="text-gray-500">({o.wsNos.map((n) => `WS${n}`).join(", ")})</span></th>
                {m.machines.map((mc) => {
                  const v = m.cells[`${o.id}|${mc}`];
                  const used = m.uses[o.id]?.includes(mc);
                  const band = skillBand(v, m.minSkill);
                  const low = band === "low";
                  const tone = SKILL_TONE[band];
                  return (
                    <td key={mc} className={`px-2 py-1 text-center font-mono ${tone} ${used ? "outline outline-2 -outline-offset-2 outline-[#7367f0]" : ""}`}>
                      {v === undefined ? "—" : formatNumber(v, 2)}{low ? " !" : ""}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

const FIELDS: { key: SettingField; label: string }[] = [
  { key: "plannedMP", label: "Planned MP" },
  { key: "targetOutputPerHour", label: "Target output (pcs/hr)" },
  { key: "targetEfficiencyPct", label: "Target efficiency %" },
  { key: "balanceTolerancePct", label: "Balance tolerance %" },
  { key: "expectedNptPct", label: "Expected NPT %" },
];

const textOf = (s: LayoutSettings): Record<SettingField, string> => ({
  plannedMP: String(s.plannedMP),
  targetOutputPerHour: s.targetOutputPerHour === null ? "" : String(s.targetOutputPerHour),
  targetEfficiencyPct: String(s.targetEfficiencyPct),
  balanceTolerancePct: String(s.balanceTolerancePct),
  expectedNptPct: String(s.expectedNptPct),
});

function WhatIfPanel() {
  const ed = useLayoutEditor();
  const current = ed.doc.layout.settings;
  const [text, setText] = useState(() => textOf(current));
  const checked = FIELDS.map((f) => ({ ...f, r: checkSettingField(f.key, text[f.key]) }));
  const errors = checked.filter((c) => !c.r.ok);
  const patch: Partial<LayoutSettings> = {};
  if (errors.length === 0) {
    for (const c of checked) {
      const value = c.r.ok ? c.r.value : null;
      if (value !== current[c.key]) (patch as Record<string, number | null>)[c.key] = value;
    }
  }
  const changed = Object.keys(patch).length > 0;
  // One engine evaluation (≈ 0.4 ms) per render while a change is typed.
  const result = changed ? settingsWhatIf(ed.doc, ed.evaluation, patch) : null;
  const apply = () => {
    if (!changed) return;
    ed.edit({ kind: "updateSettings", patch });
  };

  return (
    <section className={`${ui.card} p-4`} aria-labelledby="what-if-heading">
      <h2 id="what-if-heading" className="flex items-center gap-2 text-sm font-semibold"><FlaskConical size={16} className="text-[#7367f0]" aria-hidden /> What-if: settings</h2>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">Try other settings on this layout. The engine re-evaluates a copy; nothing changes until you apply (one undo step).</p>
      <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {checked.map((c) => (
          <div key={c.key}>
            <label htmlFor={`wi-${c.key}`} className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">{c.label}</label>
            <input id={`wi-${c.key}`} className={`${ui.input} w-full ${c.r.ok ? "" : ui.inputError}`} value={text[c.key]} aria-invalid={!c.r.ok} aria-describedby={c.r.ok ? undefined : `wi-${c.key}-err`}
              onChange={(e) => setText({ ...text, [c.key]: e.target.value })} />
            {!c.r.ok && <p id={`wi-${c.key}-err`} className={ui.fieldError}>{c.r.error}</p>}
          </div>
        ))}
      </div>

      {result && !result.ok && <p className={`mt-3 ${ui.notice.error}`}>{result.reason}</p>}
      {result && result.ok && (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-left text-gray-500"><th scope="col" className="py-1">KPI</th><th scope="col" className="py-1 text-right">Now</th><th scope="col" className="py-1 text-right">What-if</th><th scope="col" className="py-1 text-right">Change</th></tr></thead>
            <tbody>
              {result.rows.map((r) => (
                <tr key={r.key} className="border-t border-gray-100 dark:border-gray-800">
                  <th scope="row" className="py-1 text-left font-normal">{KPI_DEFINITIONS[r.key].label}</th>
                  <td className="py-1 text-right font-mono">{formatKpi(r.key, r.before)}</td>
                  <td className="py-1 text-right font-mono">{formatKpi(r.key, r.after)}</td>
                  <td className="py-1 text-right font-mono">{r.delta === null ? "—" : `${r.delta > 0 ? "+" : ""}${formatNumber(r.delta, KPI_DEFINITIONS[r.key].decimals)}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="mt-2 text-xs">Feasible: {result.feasibleBefore ? "yes" : "no"} → {result.feasibleAfter ? "yes" : "no"} · {result.warningsAfter} engine warning(s) after.</p>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className={ui.buttonPrimary} onClick={apply} disabled={!changed || !ed.editable}>Apply to this draft</button>
        <button type="button" className={ui.buttonSecondary} onClick={() => setText(textOf(current))} disabled={!changed && errors.length === 0}>Discard</button>
        {!ed.editable && <span className="text-xs text-gray-500">{ed.approved ? "Approved: what-if only, nothing can be applied." : "Applying needs a tablet or desktop."}</span>}
      </div>
    </section>
  );
}

export default function LayoutAnalytics() {
  const { evaluation } = useLayoutEditor();
  const workload = useMemo(() => operationWorkloadChart(evaluation), [evaluation]);
  const loads = useMemo(() => unitLoadChart(evaluation), [evaluation]);
  return (
    <div className="space-y-4">
      <BoardHeader view="analytics" />
      <WhatIfPanel />
      <BarChart title="Operation workload (control chart)" unit="Workload per operation, min/pc (F12)" model={workload} />
      <BarChart title="Operator load" unit="Load per operator unit, min/pc (merged groups as one, F19)" model={loads} />
      <SkillHeatMap />
    </div>
  );
}
