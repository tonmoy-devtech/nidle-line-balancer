// KPI & workload analytics for an open layout (Phase 4e): workload control
// chart, operator load chart (with operator names), a settings what-if and
// (engine 1.1.0) the optimizer's resource what-if: absent operators and machine
// counts re-evaluate the current layout and re-optimise in the worker. Shares the
// editor state with the board (unsaved edits included). Every number is an
// engine value; bar widths are display scaling from utils/analytics.ts.
import { useMemo, useState } from "react";
import { Ban, FlaskConical, Play, Search, Users } from "lucide-react";
import Spinner from "../../components/common/Spinner.tsx";
import { useOptimizerWorker } from "../../hooks/useOptimizerWorker.ts";
import { resultFreshness } from "../../services/line-balancing/optimizerClient.ts";
import { canonicalJson } from "../../services/line-balancing/storage/canonicalJson.ts";
import type { LayoutEvaluation } from "../../utils/line-balancing/layoutEvaluation.ts";
import type { LayoutAlternative } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import * as ui from "../../components/common/uiClasses.ts";
import BoardHeader from "../../components/line-balancing/board/BoardHeader.tsx";
import { useLayoutEditor } from "../../contexts/LayoutEditorContext.tsx";
import { operationWorkloadChart, resourceWhatIf, settingsWhatIf, unitLoadChart, type BarChartModel } from "../../utils/line-balancing/analytics.ts";
import { checkSettingField, type SettingField } from "../../utils/line-balancing/fieldParsing.ts";
import { formatKpi, formatNumber, KPI_DEFINITIONS } from "../../utils/line-balancing/kpiFormat.ts";
import type { LayoutSettings } from "../../types/pre-production/lineBalancing.types.ts";

const STATUS_COLOR = { over: "bg-rose-500", under: "bg-amber-400", within: "bg-emerald-500" } as const;
const STATUS_TEXT = { over: "over UCL", under: "under LCL", within: "within" } as const;
const LINE_STYLE = { cl: "border-[#7367f0]", ucl: "border-rose-500 border-dashed", lcl: "border-amber-500 border-dashed" } as const;

function BarChart({ title, unit, model, labelHeading, operatorColumn = false }: { title: string; unit: string; model: BarChartModel; labelHeading?: string; operatorColumn?: boolean }) {
  const cols = operatorColumn
    ? "grid-cols-[minmax(0,5rem)_minmax(0,7rem)_minmax(0,1fr)_4.5rem] sm:grid-cols-[minmax(0,8rem)_minmax(0,12rem)_minmax(0,1fr)_7rem]"
    : "grid-cols-[minmax(0,9rem)_minmax(0,1fr)_4.5rem] sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)_7rem]";
  return (
    <section className={`${ui.card} p-4`} aria-label={title}>
      <h2 className="text-sm font-semibold">{title}</h2>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
        {unit}. {model.lines.map((l) => `${l.key.toUpperCase()} ${formatNumber(l.value, 3)}`).join(" · ")}. Bar colour and text: over UCL / within / under LCL.
      </p>
      {operatorColumn && (
        <div className={`mb-1 grid ${cols} gap-2 border-b border-gray-100 pb-1 text-[11px] font-semibold text-gray-500 dark:border-gray-800 dark:text-gray-400`} aria-hidden>
          <span>{labelHeading ?? "Item"}</span><span>Operator</span><span>Load</span><span className="text-right">min/pc</span>
        </div>
      )}
      <ul className="space-y-1">
        {model.bars.map((b) => (
          <li key={b.key} className={`grid ${cols} items-center gap-2 text-xs`}>
            <span className="truncate" title={b.label}>{b.label}</span>
            {operatorColumn && (
              <span className={`truncate ${b.operator ? "" : "italic text-gray-400"}`} title={b.operator ?? "No operator assigned"}>{b.operator ?? "Unassigned"}</span>
            )}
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

type ResourceKpi = "layoutMP" | "layoutPeople" | "predictedOutput" | "balanceEfficiencyPct" | "predictedLineEfficiencyPct";
const RESOURCE_KPIS: ResourceKpi[] = ["layoutMP", "layoutPeople", "predictedOutput", "balanceEfficiencyPct", "predictedLineEfficiencyPct"];
const kpiOf = (e: LayoutEvaluation | null | undefined, key: ResourceKpi) => (e ? e.metrics.kpis[key] : null);

/** Optimizer what-if: mark operators absent / change machine counts, then re-evaluate and re-optimise (nothing is saved). */
function ResourceWhatIfPanel() {
  const ed = useLayoutEditor();
  const { doc, evaluation } = ed;
  const [absent, setAbsent] = useState<string[]>([]);
  const [machineText, setMachineText] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState("");
  const { state: optimizer, client } = useOptimizerWorker();

  const inventory = doc.context.machineInventory;
  const machineErrors: Record<string, string> = {};
  const machines: Record<string, number> = {};
  for (const [mc, text] of Object.entries(machineText)) {
    const n = Number(text.trim());
    if (text.trim() === "" || !Number.isInteger(n) || n < 0) machineErrors[mc] = "A whole number, 0 or more.";
    else if (n !== (inventory?.[mc] ?? 0)) machines[mc] = n;
  }
  const hasChange = absent.length > 0 || Object.keys(machines).length > 0;
  const valid = Object.keys(machineErrors).length === 0;
  // Keyed on the canonical machine change, so the engine re-runs only when the change itself changes.
  const machinesKey = canonicalJson(machines);
  const result = useMemo(
    () => (hasChange && valid ? resourceWhatIf(doc, { absent, machines: JSON.parse(machinesKey) as Record<string, number> }) : null),
    [doc, absent, machinesKey, hasChange, valid],
  );
  const inputKey = result?.ok ? canonicalJson(result.input) : null;
  const freshness = inputKey ? resultFreshness(optimizer, inputKey) : "none";
  const done = optimizer.status === "done" && freshness === "current" ? optimizer.result : null;

  const usedOperators = new Set(doc.layout.workstations.map((w) => w.operator.trim()).filter((x) => x !== ""));
  const operators = doc.context.operators
    .filter((o) => o.present)
    .filter((o) => `${o.id} ${o.name}`.toLowerCase().includes(filter.trim().toLowerCase()))
    .sort((a, b) => Number(usedOperators.has(b.id)) - Number(usedOperators.has(a.id)) || a.id.localeCompare(b.id));
  const toggle = (id: string) => setAbsent((xs) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]));
  const columns: { label: string; e: LayoutEvaluation | null | undefined; alt?: LayoutAlternative }[] = [
    { label: "Current layout (now)", e: evaluation },
    { label: "Current layout (after change)", e: result?.ok ? result.currentAfter : null },
    ...(done ? done.alternatives.map((a) => ({ label: `${a.label} (re-optimised)`, e: a.status === "ok" ? a.evaluation : null, alt: a })) : []),
  ];

  return (
    <section className={`${ui.card} p-4`} aria-labelledby="resource-what-if-heading">
      <h2 id="resource-what-if-heading" className="flex items-center gap-2 text-sm font-semibold"><Users size={16} className="text-[#7367f0]" aria-hidden /> What-if: operators and machines</h2>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">Mark operators absent or change machine counts. The current layout is re-checked at once; <b>Re-optimise</b> runs AI Suggest with the change in the background. Nothing is saved.</p>
      {inventory === null ? (
        <p className={ui.notice.warn}>This layout&apos;s stored data has no machine inventory (for example an imported layout), so the resource what-if is not available.</p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="min-w-0">
              <div className="mb-1 flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-gray-600 dark:text-gray-300">Absent operators ({absent.length})</h3>
                <label className="relative">
                  <span className="sr-only">Find operator</span>
                  <Search size={12} className="pointer-events-none absolute left-2 top-2 text-gray-400" aria-hidden />
                  <input className={`${ui.input} w-40 py-1 pl-6 text-xs`} placeholder="Find operator" value={filter} onChange={(e) => setFilter(e.target.value)} />
                </label>
              </div>
              <ul className="max-h-48 space-y-0.5 overflow-y-auto rounded border border-gray-100 p-2 text-xs dark:border-gray-800">
                {operators.map((o) => (
                  <li key={o.id}>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="h-3.5 w-3.5 accent-[#7367f0]" checked={absent.includes(o.id)} onChange={() => toggle(o.id)} />
                      <span className="truncate">{o.name} <span className="text-gray-500">({o.id})</span>{usedOperators.has(o.id) && <span className="ml-1 text-[10px] text-[#7367f0]">in this layout</span>}</span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
            <div className="min-w-0">
              <h3 className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">Machines on the line</h3>
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                {Object.keys(inventory).sort().map((mc) => (
                  <div key={mc}>
                    <label htmlFor={`rw-${mc}`} className="block text-[11px] font-semibold text-gray-600 dark:text-gray-300">{mc} <span className="font-normal text-gray-400">({inventory[mc]})</span></label>
                    <input id={`rw-${mc}`} inputMode="numeric" className={`${ui.input} w-full py-1 text-xs ${machineErrors[mc] ? ui.inputError : ""}`} value={machineText[mc] ?? String(inventory[mc])}
                      aria-invalid={!!machineErrors[mc]} onChange={(e) => setMachineText({ ...machineText, [mc]: e.target.value })} />
                    {machineErrors[mc] && <p className={ui.fieldError}>{machineErrors[mc]}</p>}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {result && !result.ok && <p className={`mt-3 ${ui.notice.error}`}>{result.reason}</p>}
          {result?.ok && (
            <ul className="mt-3 list-disc space-y-0.5 pl-5 text-xs text-gray-700 dark:text-gray-300">
              {result.explanation.map((x) => <li key={x}>{x}</li>)}
              <li>Current layout after the change: {result.currentAfter.feasible ? "still feasible" : <b className="text-rose-700 dark:text-rose-300">not feasible</b>}
                {!result.currentAfter.feasible && ` (${[...result.currentAfter.metrics.warnings, ...result.currentAfter.constraints.warnings].filter((w) => w.severity === "error").length} errors)`}.</li>
            </ul>
          )}

          <div className="mt-3 flex flex-wrap items-center gap-2">
            {optimizer.status === "running" ? (
              <button type="button" className={ui.buttonSecondary} onClick={() => client.cancel()}><Spinner size="xs" /> Re-optimising… <Ban size={12} aria-hidden /> Cancel</button>
            ) : (
              <button type="button" className={ui.buttonPrimary} disabled={!result?.ok || !inputKey} onClick={() => result?.ok && inputKey && client.run(result.input, inputKey)}>
                <Play size={14} aria-hidden /> Re-optimise with this change
              </button>
            )}
            <button type="button" className={ui.buttonSecondary} disabled={!hasChange && Object.keys(machineText).length === 0} onClick={() => { setAbsent([]); setMachineText({}); client.reset(); }}>Clear</button>
            {optimizer.status === "done" && freshness === "stale" && <span className="text-xs text-amber-700 dark:text-amber-300">The change was edited after the last run; re-optimise to update.</span>}
            {optimizer.status === "failed" && <span className="text-xs text-rose-700 dark:text-rose-300">{optimizer.message}</span>}
          </div>

          {result?.ok && (
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-xs">
                <thead>
                  <tr className="text-left text-gray-500">
                    <th scope="col" className="py-1">KPI</th>
                    {columns.map((c) => <th key={c.label} scope="col" className="py-1 text-right">{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {RESOURCE_KPIS.map((key) => (
                    <tr key={key} className="border-t border-gray-100 dark:border-gray-800">
                      <th scope="row" className="py-1 text-left font-normal">{KPI_DEFINITIONS[key].label}</th>
                      {columns.map((c) => <td key={c.label} className="py-1 text-right font-mono">{c.alt && c.alt.status !== "ok" ? "—" : formatKpi(key, kpiOf(c.e, key))}</td>)}
                    </tr>
                  ))}
                  <tr className="border-t border-gray-100 dark:border-gray-800">
                    <th scope="row" className="py-1 text-left font-normal">Feasible</th>
                    {columns.map((c) => <td key={c.label} className="py-1 text-right">{c.alt && c.alt.status !== "ok" ? <span title={c.alt.reason ?? undefined}>no result</span> : c.e ? (c.e.feasible ? "yes" : "no") : "—"}</td>)}
                  </tr>
                </tbody>
              </table>
              {!done && <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Re-optimise to compare with what AI Suggest would build under the change. To use one, set the attendance or machines in a new layout (wizard step 3) or run AI Suggest from the board.</p>}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default function LayoutAnalytics() {
  const { doc, evaluation } = useLayoutEditor();
  const workload = useMemo(() => operationWorkloadChart(evaluation), [evaluation]);
  const operatorNames = useMemo(() => new Map(doc.context.operators.map((o) => [o.id, o.name])), [doc.context.operators]);
  const loads = useMemo(() => unitLoadChart(evaluation, operatorNames), [evaluation, operatorNames]);
  return (
    <div className="space-y-4">
      <BoardHeader view="analytics" />
      <WhatIfPanel />
      <ResourceWhatIfPanel />
      <BarChart title="Operation workload (control chart)" unit="Workload per operation, min/pc" model={workload} />
      <BarChart title="Operator load" unit="Load per operator unit, min/pc (merged groups as one)" model={loads} labelHeading="Workstation" operatorColumn />
    </div>
  );
}
