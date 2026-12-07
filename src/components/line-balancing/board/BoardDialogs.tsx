import { useState } from "react";
import { useNavigate } from "react-router-dom";
import Dialog from "./Dialog.tsx";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { copyOfVersion } from "../../../utils/line-balancing/layoutDocumentFactory.ts";
import { randomId } from "../../../services/line-balancing/layoutDocument.service.ts";
import { layoutPath } from "../../../utils/app/navigation.ts";
import * as ui from "../../common/uiClasses.ts";
import Spinner from "../../common/Spinner.tsx";

/** D4: an OB-table drop of a split operation asks which workstation it leaves. */
export function ChooseSourceDialog() {
  const { doc } = useLayoutEditor();
  const board = useBoard();
  const c = board.chooseSource;
  if (!c) return null;
  const to = doc.layout.workstations.find((w) => w.id === c.targetWsId);
  return (
    <Dialog title={`Move operation ${c.seq} to WS${to?.no}`} onClose={() => board.resolveChoice(null)}>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">This operation is split over several workstations. Which one should it leave?</p>
      <div className="flex flex-wrap gap-2">
        {c.fromWsIds.map((id) => {
          const w = doc.layout.workstations.find((x) => x.id === id);
          return <button key={id} type="button" className={ui.buttonPrimary} onClick={() => board.resolveChoice(id)}>From WS{w?.no}</button>;
        })}
        <button type="button" className={ui.buttonSecondary} onClick={() => board.resolveChoice(null)}>Cancel</button>
      </div>
    </Dialog>
  );
}

/** Save conflict (another tab saved first): never overwrite; the user chooses. */
export function ConflictDialog() {
  const ed = useLayoutEditor();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (ed.saveStatus.kind !== "conflict") return null;
  const stored = ed.saveStatus.stored;

  const saveAsNew = async () => {
    setBusy(true);
    const copy = copyOfVersion(ed.doc, { layoutId: randomId(), versionId: randomId(), at: new Date().toISOString(), name: ed.doc.name, kind: "copy" });
    const r = await ed.service.create(copy);
    setBusy(false);
    if (!r.ok) return setError(r.error.message);
    ed.leaveAllowed.current = true;
    ed.clearSaveStatus();
    navigate(layoutPath(copy.versionId, "board"));
  };
  const loadStored = () => {
    if (!stored) return;
    if (!window.confirm("Discard your unsaved edits on this board and load the version saved in the other tab?")) return;
    ed.load(stored);
    ed.clearSaveStatus();
  };
  return (
    <Dialog title="This draft was saved elsewhere" onClose={ed.clearSaveStatus}>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">{ed.saveStatus.message}</p>
      <div className="flex flex-col gap-2">
        <button type="button" className={ui.buttonPrimary} onClick={() => void saveAsNew()} disabled={busy}>{busy && <Spinner size="xs" />} Save my version as a new layout</button>
        <button type="button" className={ui.buttonSecondary} onClick={loadStored} disabled={!stored || busy}>Load the saved version (discards my edits)</button>
        <button type="button" className={ui.buttonSecondary} onClick={ed.clearSaveStatus} disabled={busy}>Cancel (keep editing)</button>
      </div>
      {error && <p className="mt-2 text-sm text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
    </Dialog>
  );
}
