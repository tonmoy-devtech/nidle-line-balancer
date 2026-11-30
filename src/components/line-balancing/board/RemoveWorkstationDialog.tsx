// Remove a workstation (Phase 4d-3, E3): a dry-run lists exactly what the
// removal will change; an empty WS is removed without a dialog. A merged WS
// can't be removed: an alert says to unmerge it first. Always undoable.
import { useCallback, useMemo } from "react";
import Dialog from "./Dialog.tsx";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { removalPreview } from "../../../utils/line-balancing/board/workstationActions.ts";
import * as ui from "../../common/uiClasses.ts";

/** Starts a removal: simple → removed at once (undoable); otherwise the confirmation dialog opens. */
export function useRequestRemoval() {
  const ed = useLayoutEditor();
  const board = useBoard();
  return useCallback(
    (wsId: string) => {
      const ws = ed.doc.layout.workstations.find((w) => w.id === wsId);
      const p = removalPreview(ed.doc.layout, wsId);
      if (!ws) return board.announce("Not changed: workstation not found");
      if (!p.ok) return board.setRemoving(wsId); // the dialog shows why (e.g. merged)
      if (p.value.simple) {
        board.perform(p.value.edit, `Removed empty WS${ws.no}`);
        if (board.drawer && "wsId" in board.drawer && board.drawer.wsId === wsId) board.closeDrawer();
      } else {
        board.setRemoving(wsId);
      }
    },
    [board, ed.doc.layout],
  );
}

export default function RemoveWorkstationDialog() {
  const ed = useLayoutEditor();
  const board = useBoard();
  const wsId = board.removing;
  const ws = ed.doc.layout.workstations.find((w) => w.id === wsId);
  const preview = useMemo(() => (wsId ? removalPreview(ed.doc.layout, wsId) : null), [ed.doc.layout, wsId]);
  if (!wsId || !ws || !preview) return null;
  const close = () => board.setRemoving(null);
  if (!preview.ok) {
    return (
      <Dialog title={`Can't remove WS${ws.no}`} onClose={close}>
        <p role="alert" className={`${ui.notice.warn} mb-3`}>{preview.error}</p>
        <button type="button" className={ui.buttonSecondary} onClick={close}>OK</button>
      </Dialog>
    );
  }
  const remove = () => {
    board.perform(preview.value.edit, `Removed WS${ws.no}`);
    close();
    if (board.drawer && "wsId" in board.drawer && board.drawer.wsId === ws.id) board.closeDrawer();
  };
  return (
    <Dialog title={`Remove WS${ws.no}?`} onClose={close}>
      <p className="mb-2 text-sm text-gray-600 dark:text-gray-300">This will also:</p>
      <ul className="mb-3 list-disc space-y-1 pl-5 text-sm">{preview.value.effects.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
      <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">Other workstation numbers are not changed. You can undo this.</p>
      <div className="flex gap-2">
        <button type="button" className={`${ui.buttonPrimary} bg-rose-600 hover:bg-rose-700`} onClick={remove}>Remove WS{ws.no}</button>
        <button type="button" className={ui.buttonSecondary} onClick={close}>Cancel</button>
      </div>
    </Dialog>
  );
}
