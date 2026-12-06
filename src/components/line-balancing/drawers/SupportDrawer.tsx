// Supported operations of one workstation (Phase 4d-3, plan §3.2). Both typed
// values (minutes, pieces) are kept; the marker says which the engine reads
// (approved F7 inputs); allocated minutes are the engine's.
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import Drawer from "./Drawer.tsx";
import NumberField from "../board/NumberField.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { parseNumberText } from "../../../utils/line-balancing/fieldParsing.ts";
import { supportUsage } from "../../../utils/line-balancing/board/workstationActions.ts";
import { checkPlacement } from "../../../utils/line-balancing/board/placementRules.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";
import * as ui from "../../common/uiClasses.ts";

const USAGE_TEXT = {
  wsTotal: "Minutes mode with a workstation total: the engine budgets the workstation support minutes and shares them by effective SMV. Per-operation minutes are kept but not used.",
  perOperationMinutes: "Minutes mode: the engine uses each operation's support minutes.",
  perOperationPieces: "Pieces mode: the engine uses each operation's support pieces × effective SMV.",
} as const;

const SUPPORT_CODES = new Set(["ASSIGN_AND_SUPPORT_SAME_WS", "SUPPORT_EXCEEDS_AVAILABLE", "SUPPORT_MINUTES_UNUSED", "INVALID_SUPPORT_VALUE", "SUPPORT_ONLY_OPERATION"]);

export default function SupportDrawer({ wsId }: { wsId: string }) {
  const ed = useLayoutEditor();
  const board = useBoard();
  const [adding, setAdding] = useState("");
  const ws = ed.doc.layout.workstations.find((w) => w.id === wsId);
  if (!ws) return null;
  const readOnly = !ed.editable;
  const metrics = ed.evaluation.metrics.workstations.find((m) => m.id === wsId) ?? null;
  const usage = supportUsage(ws, ed.doc.layout.settings);
  const notes = [...ed.evaluation.metrics.warnings, ...ed.evaluation.constraints.warnings].filter((w) => w.wsNo === ws.no && SUPPORT_CODES.has(w.code));
  // v3 parity: every operation is listed; ones the placement rules refuse are disabled with the reason.
  const candidates = ed.doc.layout.ob
    .filter((o) => !ws.supportOps.some((r) => r.seq === o.seq))
    .sort((a, b) => a.seq - b.seq)
    .map((o) => {
      const check = checkPlacement(ed.doc.layout, ws, o.seq, "support", ed.doc.context.helperMachineTypes);
      const blocked = check.ok ? null : ws.assignOps.some((r) => r.seq === o.seq) ? "assigned here" : "M/C mismatch";
      return { o, blocked, reason: check.ok ? "" : check.reason };
    });
  const label = `WS${ws.no}`;

  return (
    <Drawer title={`Support given by workstation ${ws.no}`} subtitle={`Support mode: ${ed.doc.layout.settings.supportMode === "pcs" ? "pieces" : "minutes"} (change it in Settings)`} onClose={board.closeDrawer}>
      <p className={ui.notice.info}>{USAGE_TEXT[usage]}</p>
      <NumberField
        id={`supmin-${ws.id}`}
        label="Workstation support minutes"
        unit="min/hr"
        value={ws.supMin}
        parse={(t) => parseNumberText(t, { label: "Support minutes" })}
        readOnly={readOnly}
        onCommit={(v) => board.perform({ kind: "setWorkstationSupportMinutes", wsId: ws.id, minutes: v as number }, `${label} support minutes set to ${v}`)}
        help={`Engine support budget: ${formatKpi("minutes", metrics?.supportBudget ?? null)}.`}
      />

      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Supported operations ({ws.supportOps.length})</h3>
        {ws.supportOps.length === 0 && <p className="text-xs text-gray-500">None.</p>}
        {ws.supportOps.map((ref) => {
          const op = ed.doc.layout.ob.find((o) => o.seq === ref.seq);
          const entry = metrics?.entries.find((e) => e.seq === ref.seq && e.role === "support");
          return (
            <div key={ref.seq} className="space-y-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm"><b className="font-mono">{ref.seq}</b> {op?.operation ?? ""} <span className="text-xs text-gray-500">· engine allocates {formatKpi("minutes", entry?.allocatedMinutes ?? null)}</span></p>
                {!readOnly && (
                  <button type="button" className="rounded p-1 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-500/10" aria-label={`Remove support for operation ${ref.seq}`} onClick={() => board.perform({ kind: "removeSupport", seq: ref.seq, wsId: ws.id }, `${label} no longer supports operation ${ref.seq}`)}>
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumberField id={`sm-${ws.id}-${ref.seq}`} label={`Minutes${usage === "perOperationMinutes" ? " (in use)" : ""}`} unit="min/hr" value={ref.supportMin} parse={(t) => parseNumberText(t, { label: "Support minutes" })} readOnly={readOnly} onCommit={(v) => board.perform({ kind: "setSupportMinutes", seq: ref.seq, wsId: ws.id, minutes: v as number }, `Support minutes of operation ${ref.seq} on ${label} set to ${v}`)} />
                <NumberField id={`sp-${ws.id}-${ref.seq}`} label={`Pieces${usage === "perOperationPieces" ? " (in use)" : ""}`} unit="pcs/hr" value={ref.supportPcs} parse={(t) => parseNumberText(t, { label: "Support pieces" })} readOnly={readOnly} onCommit={(v) => board.perform({ kind: "setSupportPieces", seq: ref.seq, wsId: ws.id, pieces: v as number }, `Support pieces of operation ${ref.seq} on ${label} set to ${v}`)} />
              </div>
            </div>
          );
        })}
        {!readOnly && (
          <div className="flex items-end gap-2">
            <div className="flex-1">
              <label htmlFor={`add-sup-${ws.id}`} className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Add a supported operation</label>
              <select id={`add-sup-${ws.id}`} className={ui.input} value={adding} onChange={(e) => setAdding(e.target.value)}>
                <option value="">Choose an operation…</option>
                {candidates.map(({ o, blocked, reason }) => (
                  <option key={o.seq} value={o.seq} disabled={blocked !== null} title={reason || undefined}>
                    {o.seq} {o.operation} ({o.mcType}){blocked ? ` — ${blocked}` : ""}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className={ui.buttonPrimary}
              disabled={adding === ""}
              onClick={() => {
                const seq = Number(adding);
                if (board.perform({ kind: "addSupport", seq, wsId: ws.id, supportMin: 0, supportPcs: 0 }, `${label} now supports operation ${seq} (0 minutes, 0 pieces: set a value)`)) setAdding("");
              }}
            >
              <Plus size={14} aria-hidden /> Add
            </button>
          </div>
        )}
      </section>
      {notes.length > 0 && <ul className="space-y-1 text-xs">{notes.map((w, i) => <li key={i} className={w.severity === "error" ? "text-rose-700 dark:text-rose-300" : "text-amber-800 dark:text-amber-200"}>{w.message}</li>)}</ul>}
    </Drawer>
  );
}
