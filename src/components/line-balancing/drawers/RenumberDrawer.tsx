// Explicit renumbering (Phase 4d-3, plan §3.3): nothing is renumbered until
// Apply; the preview lists every number that changes; merges follow.
import { useState } from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import Drawer from "./Drawer.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { currentOrder, moveInOrder, renumberPreview } from "../../../utils/line-balancing/board/workstationActions.ts";
import * as ui from "../../common/uiClasses.ts";

export default function RenumberDrawer() {
  const ed = useLayoutEditor();
  const board = useBoard();
  const [order, setOrder] = useState(() => currentOrder(ed.doc.layout));
  const byId = new Map(ed.doc.layout.workstations.map((w) => [w.id, w]));
  const preview = renumberPreview(ed.doc.layout, order);
  const engineNumberErrors = ed.evaluation.metrics.warnings.filter((w) => w.code === "DUPLICATE_WORKSTATION_NUMBER" || w.code === "INVALID_WORKSTATION_NUMBER");
  const move = (i: number, d: -1 | 1) => {
    setOrder((o) => moveInOrder(o, i, d));
    setTimeout(() => document.getElementById(`renum-${d === -1 ? "up" : "down"}-${i + d}`)?.focus(), 0);
  };
  return (
    <Drawer title="Renumber workstations" subtitle="Set the order; numbers become 1, 2, 3 … only when you apply." onClose={board.closeDrawer}>
      {engineNumberErrors.length > 0 && <div className={ui.notice.warn}><ul className="list-disc pl-5 text-xs">{engineNumberErrors.map((w, i) => <li key={i}>{w.message}</li>)}</ul></div>}
      <ol className="space-y-1" aria-label="New workstation order">
        {order.map((id, i) => {
          const w = byId.get(id);
          return (
            <li key={id} className="flex items-center gap-2 rounded border border-gray-200 px-2 py-1 dark:border-gray-700">
              <span className="w-12 font-mono text-xs text-gray-500">#{i + 1}</span>
              <span className="flex-1 text-sm">WS{w?.no} <span className="font-mono text-xs text-gray-500">{w?.mcType}</span> <span className="text-xs text-gray-500">{w?.assignOps.map((r) => r.seq).join(", ")}</span></span>
              <button id={`renum-up-${i}`} type="button" className="rounded p-1 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-gray-800" onClick={() => move(i, -1)} disabled={i === 0 || !ed.editable} aria-label={`Move WS${w?.no} up`}><ArrowUp size={14} /></button>
              <button id={`renum-down-${i}`} type="button" className="rounded p-1 hover:bg-gray-100 disabled:opacity-30 dark:hover:bg-gray-800" onClick={() => move(i, 1)} disabled={i === order.length - 1 || !ed.editable} aria-label={`Move WS${w?.no} down`}><ArrowDown size={14} /></button>
            </li>
          );
        })}
      </ol>
      <div className="text-xs" role="status">
        {preview.length === 0 ? <p className="text-gray-500">No number changes.</p> : <p>Changes: {preview.map((p) => `WS${p.from} → WS${p.to}`).join(", ")}. Merged groups follow the new numbers.</p>}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          className={ui.buttonPrimary}
          disabled={preview.length === 0 || !ed.editable}
          onClick={() => {
            if (board.perform({ kind: "renumberWorkstations", order }, `Renumbered ${preview.length} workstation${preview.length === 1 ? "" : "s"}`)) board.closeDrawer();
          }}
        >
          Apply renumbering
        </button>
        <button type="button" className={ui.buttonSecondary} onClick={() => setOrder(currentOrder(ed.doc.layout))}>Reset</button>
      </div>
    </Drawer>
  );
}
