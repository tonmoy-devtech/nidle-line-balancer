// Add N workstations (D7, E6) and open Renumber / Settings (Phase 4d-3).
import { useState } from "react";
import { Link2, ListOrdered, Plus, SlidersHorizontal } from "lucide-react";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { addWorkstationsEdit, ADD_WS_MAX, ADD_WS_MIN } from "../../../utils/line-balancing/board/workstationActions.ts";
import MachineTypeSelect from "./MachineTypeSelect.tsx";
import * as ui from "../../common/uiClasses.ts";

export default function WorkstationToolbar() {
  const ed = useLayoutEditor();
  const board = useBoard();
  const [count, setCount] = useState("1");
  const [mc, setMc] = useState("");
  const [error, setError] = useState<string | null>(null);
  const add = () => {
    const r = addWorkstationsEdit(count, mc);
    if (!r.ok) return setError(r.error);
    setError(null);
    board.perform(r.edit, `Added ${r.count} workstation${r.count === 1 ? "" : "s"}${mc.trim() ? ` (${mc.trim()})` : ""}`);
  };
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg bg-white p-3 shadow-sm dark:bg-[#1a2232]" role="group" aria-label="Workstation tools">
      {ed.editable && (
        <>
          <div>
            <label htmlFor="add-ws-count" className={ui.label}>Add workstations</label>
            <input id="add-ws-count" inputMode="numeric" className={`${ui.input} w-20 ${error ? ui.inputError : ""}`} value={count} onChange={(e) => { setCount(e.target.value); setError(null); }} onKeyDown={(e) => e.key === "Enter" && add()} aria-invalid={!!error} aria-describedby={error ? "add-ws-error" : undefined} />
          </div>
          <div>
            <label htmlFor="add-ws-mc" className={ui.label}>Machine (optional)</label>
            <MachineTypeSelect id="add-ws-mc" className="w-44" value={mc} onChange={setMc} />
          </div>
          <button type="button" className={ui.buttonPrimary} onClick={add}><Plus size={14} aria-hidden /> Add</button>
          {error && <p id="add-ws-error" className={`${ui.fieldError} w-full`} role="alert">{error}</p>}
          <span className="text-[11px] text-gray-500 dark:text-gray-400">{ADD_WS_MIN}–{ADD_WS_MAX} at a time · next free numbers · one undo step</span>
        </>
      )}
      <span className="ml-auto flex gap-2">
        {ed.editable && <button type="button" className={ui.buttonSecondary} onClick={() => board.openDrawer({ kind: "merge" })}><Link2 size={14} aria-hidden /> Merge…</button>}
        <button type="button" className={ui.buttonSecondary} onClick={() => board.openDrawer({ kind: "renumber" })} disabled={!ed.editable}><ListOrdered size={14} aria-hidden /> Renumber…</button>
        <button type="button" className={ui.buttonSecondary} onClick={() => board.openDrawer({ kind: "settings" })}><SlidersHorizontal size={14} aria-hidden /> Settings</button>
      </span>
    </div>
  );
}
