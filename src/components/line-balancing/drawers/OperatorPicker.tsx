// Operator picker (Phase 4d-4, D6 / D10, F1–F3). Every candidate is judged by
// a trial evaluation of the real edit; the engine's findings and performance
// sources are shown verbatim. The scope (this WS / whole merged group) and the
// affected workstations are visible before any Assign. One undo step each.
import { useId, useMemo, useState } from "react";
import { AlertTriangle, Search, UserMinus } from "lucide-react";
import Drawer from "./Drawer.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { assignOperatorEdit, evaluateCandidates, filterCandidates, mergedMembers, scopeTargets, unknownOperators, type OperatorScope } from "../../../utils/line-balancing/board/operatorCandidates.ts";
import { formatKpi, formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import * as ui from "../../common/uiClasses.ts";

const SOURCE = { history: "history", machineSkill: "machine skill", standard: "standard 100 %" } as const;

export default function OperatorPicker({ wsId, initialScope }: { wsId: string; initialScope?: OperatorScope }) {
  const ed = useLayoutEditor();
  const board = useBoard();
  const members = mergedMembers(ed.doc.layout, wsId);
  const [scope, setScope] = useState<OperatorScope>(initialScope ?? (members ? "group" : "ws"));
  const [query, setQuery] = useState("");
  const [presentOnly, setPresentOnly] = useState(true);
  const countId = useId();
  const ws = ed.doc.layout.workstations.find((w) => w.id === wsId);
  // F3: one trial per candidate, recomputed only when the document (or scope) changes.
  const candidates = useMemo(() => (ws ? evaluateCandidates(ed.doc, ed.evaluation, wsId, scope) : []), [ed.doc, ed.evaluation, scope, ws, wsId]);
  if (!ws) return null;
  const targets = scopeTargets(ed.doc.layout, wsId, scope);
  const names = new Map(ed.doc.context.operators.map((o) => [o.id, o.name]));
  const label = (id: string) => (id === "" ? "unstaffed" : names.has(id) ? `${names.get(id)} (${id})` : `${id} (not in this layout's snapshot)`);
  const { shown, hiddenAbsent } = filterCandidates(candidates, query, presentOnly);
  const unknown = unknownOperators(ed.doc, targets);
  const where = `WS${targets.map((t) => t.no).join(" + WS")}`;

  const assign = (operatorId: string, description: string) => {
    if (board.perform(assignOperatorEdit(targets, operatorId), description)) board.closeDrawer();
  };

  return (
    <Drawer title={`Operator for WS${ws.no}`} subtitle="Judged by the engine: each candidate is tried on a copy of the layout." onClose={board.closeDrawer} initialFocusId="operator-search">
      <section aria-label="Scope" className="space-y-2">
        {members ? (
          <fieldset>
            <legend className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">Applies to</legend>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="op-scope" className="accent-[#7367f0]" checked={scope === "group"} onChange={() => setScope("group")} /> Whole merged group (WS{members.map((m) => m.no).join(" + WS")})</label>
            <label className="flex items-center gap-2 text-sm"><input type="radio" name="op-scope" className="accent-[#7367f0]" checked={scope === "ws"} onChange={() => setScope("ws")} /> This workstation only (WS{ws.no})</label>
            {scope === "ws" && <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-200">If the members end up with different operators, the engine reports a merged-group mismatch.</p>}
          </fieldset>
        ) : (
          <p className="text-sm">Applies to <b>WS{ws.no}</b>.</p>
        )}
        <ul className="rounded-md bg-gray-50 p-2 text-xs dark:bg-[#111826]" aria-label="Affected workstations">
          {targets.map((t) => <li key={t.id}><b>WS{t.no}</b> · current operator: {label(t.operator)}</li>)}
        </ul>
        {unknown.length > 0 && <p className={`${ui.notice.warn} text-xs`}>{unknown.join(", ")} is not in this layout's operator snapshot (e.g. imported data). Choose another operator or remove it.</p>}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <label className="relative flex-1">
            <span className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Find operator</span>
            <Search size={14} className="pointer-events-none absolute left-2 top-[1.95rem] text-gray-400" aria-hidden />
            <input id="operator-search" className={`${ui.input} pl-7`} value={query} onChange={(e) => setQuery(e.target.value)} aria-describedby={countId} placeholder="Name or id" />
          </label>
          <label className="flex items-center gap-1.5 pb-2 text-xs"><input type="checkbox" className="accent-[#7367f0]" checked={presentOnly} onChange={(e) => setPresentOnly(e.target.checked)} /> Present only</label>
        </div>
        <p id={countId} className="text-xs text-gray-500 dark:text-gray-400" aria-live="polite">
          {shown.length} shown{hiddenAbsent > 0 ? ` · ${hiddenAbsent} absent operator${hiddenAbsent === 1 ? "" : "s"} hidden` : ""} · ranked by new engine errors, then predicted load
        </p>
        {ed.editable && targets.some((t) => t.operator !== "") && (
          <button type="button" className={ui.buttonSecondary} onClick={() => assign("", `Removed the operator from ${where}`)}>
            <UserMinus size={14} aria-hidden /> Remove operator from {where}
          </button>
        )}
      </section>

      <ul className="space-y-2" aria-label="Operator candidates">
        {shown.map((c) => {
          const clean = c.newErrors.length === 0 && c.refused === null;
          return (
            <li key={c.operator.id} className={`rounded-md border p-2 ${c.isCurrent ? "border-[#7367f0]" : "border-gray-200 dark:border-gray-700"}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 text-sm">
                  <span className="font-medium">{c.operator.name}</span> <span className="text-xs text-gray-500">{c.operator.id}</span>
                  {!c.operator.present && <span className="ml-1 rounded bg-gray-200 px-1 text-[10px] font-semibold dark:bg-gray-700">absent</span>}
                  {c.isCurrent && <span className="ml-1 rounded bg-[#7367f0]/15 px-1 text-[10px] font-semibold text-[#5b50d6] dark:text-[#a39cf7]">current</span>}
                  <span className="block text-xs text-gray-600 dark:text-gray-300">Predicted load {formatKpi("load", c.predictedLoad)}</span>
                </div>
                {ed.editable && !c.isCurrent && c.refused === null && (
                  <button
                    type="button"
                    className={clean ? ui.buttonPrimary : `${ui.buttonSecondary} border-amber-400 text-amber-900 dark:text-amber-200`}
                    onClick={() => assign(c.operator.id, `Assigned ${c.operator.name} (${c.operator.id}) to ${where}`)}
                    aria-label={`${clean ? "Assign" : "Assign anyway"} ${c.operator.name} to ${where}${clean ? "" : ` (${c.newErrors.length} new engine error${c.newErrors.length === 1 ? "" : "s"})`}`}
                  >
                    {clean ? "Assign" : "Assign anyway"}
                  </button>
                )}
              </div>
              {c.refused && <p className="mt-1 text-xs text-rose-700 dark:text-rose-300">{c.refused}</p>}
              {(c.newErrors.length > 0 || c.newWarnings.length > 0) && (
                <ul className="mt-1 space-y-0.5 text-[11px]">
                  {c.newErrors.map((w, i) => <li key={`e${i}`} className="flex gap-1 text-rose-700 dark:text-rose-300"><AlertTriangle size={11} className="mt-0.5 shrink-0" aria-hidden />{w.message}</li>)}
                  {c.newWarnings.map((w, i) => <li key={`w${i}`} className="text-amber-800 dark:text-amber-200">{w.message}</li>)}
                </ul>
              )}
              {c.performance.length > 0 && (
                <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
                  {c.performance.map((p) => `op ${p.seq}: ${formatNumber(p.performance, 2)} (${SOURCE[p.source]}${p.source === "history" ? `, ${p.sampleCount} samples` : ""})`).join(" · ")}
                </p>
              )}
            </li>
          );
        })}
      </ul>
    </Drawer>
  );
}
