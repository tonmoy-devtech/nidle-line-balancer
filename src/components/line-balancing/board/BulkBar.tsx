import { useBoard } from "./BoardInteraction.tsx";
import MoveToMenu from "./MoveToMenu.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { bulkMove, bulkUnassign, selectionSize } from "../../../utils/line-balancing/board/boardEdits.ts";
import * as ui from "../../common/uiClasses.ts";

/** Bulk actions on the selected operations: each is one atomic, undoable batch. */
export default function BulkBar() {
  const { doc, editable } = useLayoutEditor();
  const board = useBoard();
  const n = selectionSize(board.selection);
  if (!editable || n === 0) return null;
  const targets = [...doc.layout.workstations].sort((a, b) => a.no - b.no);
  // "Group…" when every selected item is an assigned chip on one workstation (≥ 2).
  const chipWs = [...new Set(board.selection.chips.map((c) => c.wsId))];
  const sameWs = board.selection.ops.length === 0 && board.selection.chips.length >= 2 && chipWs.length === 1 ? (chipWs[0] as string) : null;
  const run = (r: ReturnType<typeof bulkUnassign>, text: string) => {
    if (!r.ok) return board.announce(`Not changed: ${r.error}`);
    if (board.perform(r.edit, text)) board.clearSelection();
  };
  return (
    <div className="sticky top-14 z-20 flex flex-wrap items-center gap-2 rounded-b-lg border border-[#7367f0]/40 bg-[#efeefe] px-3 py-2 text-sm shadow-md dark:bg-[#272a4a]" role="region" aria-label="Bulk actions">
      <span className="font-medium">{n} selected</span>
      <MoveToMenu
        compact={false}
        label="Move selected to…"
        items={targets.map((t) => ({ key: t.id, label: `WS${t.no}${t.mcType ? ` (${t.mcType})` : ""}`, onSelect: () => run(bulkMove(doc.layout, board.selection, t.id), `Moved ${n} selected to WS${t.no}`) }))}
      />
      <button type="button" className={ui.buttonSecondary} onClick={() => run(bulkUnassign(doc.layout, board.selection), `Unassigned ${n} selected`)}>Unassign selected</button>
      {sameWs && (
        <button type="button" className={ui.buttonSecondary} onClick={() => board.openDrawer({ kind: "group", wsId: sameWs, section: "assign", preselect: board.selection.chips.map((c) => c.seq) })}>Group…</button>
      )}
      <button type="button" className="text-xs underline" onClick={board.clearSelection}>Clear selection</button>
    </div>
  );
}
