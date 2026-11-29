// Merge workstations (Phase 4d-4, D9, F4): pick ≥ 2 unmerged workstations;
// the preview shows their current Av total, operators and the engine's new
// findings. Merging never changes Av, operators or assignments.
import { useMemo, useState } from "react";
import { Link2 } from "lucide-react";
import Drawer from "./Drawer.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { mergePreview, unmergedWorkstations } from "../../../utils/line-balancing/board/mergeActions.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";
import * as ui from "../../common/uiClasses.ts";

export default function MergeDrawer({ preselect }: { preselect?: string[] }) {
  const ed = useLayoutEditor();
  const board = useBoard();
  const options = unmergedWorkstations(ed.doc.layout);
  const [picked, setPicked] = useState<string[]>(() => (preselect ?? []).filter((id) => options.some((o) => o.id === id)));
  const preview = useMemo(() => (picked.length >= 2 ? mergePreview(ed.doc, ed.evaluation, picked) : null), [ed.doc, ed.evaluation, picked]);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const nos = options.filter((o) => picked.includes(o.id)).map((o) => o.no);

  return (
    <Drawer title="Merge workstations" subtitle="One operator works the merged workstations. Available minutes and operators are not changed." onClose={board.closeDrawer}>
      <fieldset>
        <legend className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">Workstations to merge (not already merged)</legend>
        <ul className="space-y-1">
          {options.map((w) => (
            <li key={w.id}>
              <label className="flex items-start gap-2 rounded border border-gray-200 px-2 py-1 text-sm dark:border-gray-700">
                <input type="checkbox" className="mt-1 accent-[#7367f0]" checked={picked.includes(w.id)} onChange={() => toggle(w.id)} disabled={!ed.editable} />
                <span>
                  <b>WS{w.no}</b> <span className="font-mono text-xs">{w.mcType || "no M/C"}</span> · Av {w.avMin} · {w.operator || "unstaffed"}
                  <span className="block text-xs text-gray-500">ops {w.assignOps.map((r) => r.seq).join(", ") || "none"}</span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </fieldset>
      <div aria-live="polite" className="space-y-2 text-sm">
        {picked.length < 2 && <p className="text-xs text-gray-500">Choose at least two workstations.</p>}
        {preview && !preview.ok && <p className={ui.notice.error}>{preview.error}</p>}
        {preview?.ok && (
          <>
            <div className="rounded-md bg-gray-50 p-2 text-xs dark:bg-[#111826]">
              <p>Members: WS{nos.join(" + WS")}</p>
              <p>Available minutes stay as they are: total {formatKpi("minutes", preview.value.avTotal)} (one operator provides 60).</p>
              <p>Operators stay as they are: {preview.value.operators.length === 0 ? "none" : preview.value.operators.join(", ")}{preview.value.operators.length > 1 ? " (different operators: the engine will report a mismatch)" : ""}.</p>
            </div>
            {preview.value.trial.ok && (preview.value.trial.newErrors.length + preview.value.trial.newWarnings.length > 0) && (
              <div className={ui.notice.warn}>
                <p className="text-xs font-semibold">The engine will report:</p>
                <ul className="list-disc pl-5 text-xs">{[...preview.value.trial.newErrors, ...preview.value.trial.newWarnings].map((w, i) => <li key={i}>{w.message}</li>)}</ul>
                <p className="mt-1 text-xs">Not corrected automatically. After merging you can use “Split Av…” and “Set operator for group…” on the merged frame.</p>
              </div>
            )}
          </>
        )}
      </div>
      {ed.editable && (
        <button
          type="button"
          className={ui.buttonPrimary}
          disabled={!preview?.ok}
          onClick={() => {
            if (preview?.ok && board.perform(preview.value.edit, `Merged WS${nos.join(" + WS")}`)) board.closeDrawer();
          }}
        >
          <Link2 size={14} aria-hidden /> {nos.length >= 2 ? `Merge WS${nos.join(" + WS")}` : "Merge"}
        </button>
      )}
    </Drawer>
  );
}
