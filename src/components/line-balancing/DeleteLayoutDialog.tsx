// Delete one layout version (Dashboard, Saved layouts). Drafts go through the
// service's deleteDraft; approved versions are immutable, so the dialog only
// explains that. Cancel is first so it gets the initial focus.
import { useState } from "react";
import { Trash2 } from "lucide-react";
import * as ui from "../common/uiClasses.ts";
import Spinner from "../common/Spinner.tsx";
import Dialog from "./board/Dialog.tsx";
import type { LayoutSummary } from "../../types/pre-production/lineBalancingUi.types.ts";

export type DeleteTarget = Pick<LayoutSummary, "versionId" | "name" | "versionNo" | "status">;

/** onDelete resolves to an error message, or null once deleted. */
export default function DeleteLayoutDialog({ target, onCancel, onDelete }: { target: DeleteTarget; onCancel: () => void; onDelete: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = `${target.name} v${target.versionNo}`;
  if (target.status !== "draft") {
    return (
      <Dialog title={`Can't delete ${label}`} onClose={onCancel}>
        <p role="alert" className={`${ui.notice.warn} mb-3`}>Approved versions are read-only and can't be deleted.</p>
        <button type="button" className={ui.buttonSecondary} onClick={onCancel}>OK</button>
      </Dialog>
    );
  }
  const remove = async () => {
    setBusy(true);
    const failure = await onDelete();
    setBusy(false);
    if (failure) setError(failure);
  };
  return (
    <Dialog title={`Delete ${label}?`} onClose={onCancel}>
      <p className="mb-3 text-sm text-gray-600 dark:text-gray-300">This draft will be removed from this browser. This can't be undone.</p>
      {error && <p role="alert" className={`${ui.notice.error} mb-3`}>Not deleted: {error}</p>}
      <div className="flex gap-2">
        <button type="button" className={ui.buttonSecondary} onClick={onCancel}>Cancel</button>
        <button type="button" className={`${ui.buttonPrimary} bg-rose-600 hover:bg-rose-700`} disabled={busy} onClick={() => void remove()}>
          {busy ? <><Spinner size="xs" /> Deleting…</> : <><Trash2 size={14} aria-hidden /> Delete draft</>}
        </button>
      </div>
    </Dialog>
  );
}
