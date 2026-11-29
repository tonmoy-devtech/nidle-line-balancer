import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Lock, Smartphone, X } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { layoutPath } from "../../../utils/app/navigation.ts";
import { manualSmvBlockers } from "../../../utils/line-balancing/layoutReadiness.ts";

/** Approved / phone / pending-confirmation / save / last-edit notices. */
export default function EditorNotices() {
  const ed = useLayoutEditor();
  const navigate = useNavigate();
  const [draftError, setDraftError] = useState<{ message: string; draftVersionId?: string } | null>(null);
  const [dismissedEffects, setDismissedEffects] = useState<unknown>(null);
  const pending = manualSmvBlockers(ed.doc);

  const createDraft = async () => {
    const r = await ed.service.createDraftFrom(ed.doc.versionId, "edit");
    if (r.ok) navigate(layoutPath(r.value.versionId, "board"));
    else setDraftError({ message: r.error.message, ...(r.error.draftVersionId ? { draftVersionId: r.error.draftVersionId } : {}) });
  };

  return (
    <div className="space-y-2" aria-live="polite">
      {ed.approved && (
        <div className={`${ui.notice.info} flex flex-wrap items-center justify-between gap-2`}>
          <span className="flex items-center gap-2"><Lock size={16} aria-hidden /> Approved by {ed.doc.approval?.by} on {ed.doc.approval ? new Date(ed.doc.approval.at).toLocaleString() : ""}. Approved versions are read-only.</span>
          <button type="button" className={ui.buttonPrimary} onClick={() => void createDraft()}>Create a draft to edit</button>
          {draftError && (
            <p className="w-full text-rose-800 dark:text-rose-200">
              {draftError.message}{" "}
              {draftError.draftVersionId && <button type="button" className="underline" onClick={() => navigate(layoutPath(draftError.draftVersionId as string, "board"))}>Open that draft</button>}
            </p>
          )}
        </div>
      )}
      {ed.approvalComparison && !ed.approvalComparison.matches && (
        <div className={ui.notice.warn} role="alert">
          <p className="font-semibold">Re-evaluation differs from the approved result{ed.approvalComparison.engineVersionChanged ? ` (approved with engine ${ed.approvalComparison.approvedEngineVersion}, now ${ed.approvalComparison.currentEngineVersion})` : ""}.</p>
          <ul className="list-disc pl-5 text-xs">{ed.approvalComparison.differences.map((d) => <li key={d.field}>{d.field}: approved {String(d.approved)}, now {String(d.current)}</li>)}</ul>
        </div>
      )}
      {ed.phone && !ed.approved && (
        <p className={`${ui.notice.info} flex items-center gap-2`}><Smartphone size={16} aria-hidden /> Read-only on a phone. Editing needs a tablet or desktop.</p>
      )}
      {ed.changedElsewhere && <p className={`${ui.notice.warn} flex items-center gap-2`} role="alert"><AlertTriangle size={16} aria-hidden /> This version was changed in another tab. Saving here will report a conflict; nothing is overwritten.</p>}
      {pending.length > 0 && (
        <div className={ui.notice.warn} role="status">
          <p className="font-semibold">Manual SMV awaiting confirmation (blocks AI Suggest and approval):</p>
          <ul className="list-disc pl-5 text-xs">{pending.map((p) => <li key={p.message}>{p.message}</li>)}</ul>
          <p className="mt-1 text-xs">Confirm / replace controls arrive with workstation management (4d-3). Undo reverts the move.</p>
        </div>
      )}
      {ed.saveStatus.kind === "saved" && (
        <p className={`${ui.notice.ok} flex items-center justify-between gap-2`}>
          <span className="flex items-center gap-2"><CheckCircle2 size={16} aria-hidden /> {ed.saveStatus.unchanged ? "Nothing to save: the stored version is identical." : `Saved (revision ${ed.doc.revision}).`}</span>
          <button type="button" onClick={ed.clearSaveStatus} aria-label="Dismiss"><X size={14} /></button>
        </p>
      )}
      {ed.saveStatus.kind === "error" && (
        <p className={`${ui.notice.error} flex items-center justify-between gap-2`} role="alert">
          <span>Not saved: {ed.saveStatus.error.message} Your edits are still here.</span>
          <button type="button" onClick={ed.clearSaveStatus} aria-label="Dismiss"><X size={14} /></button>
        </p>
      )}
      {ed.lastError && <p className={ui.notice.error} role="alert">Not changed: {ed.lastError.reason}</p>}
      {ed.lastEffects.length > 0 && dismissedEffects !== ed.lastEffects && (
        <div className={`${ui.notice.info} flex items-start justify-between gap-2`}>
          <ul className="list-disc pl-5 text-xs">{ed.lastEffects.map((e, i) => <li key={i}>{e.message}</li>)}</ul>
          <button type="button" onClick={() => setDismissedEffects(ed.lastEffects)} aria-label="Dismiss"><X size={14} /></button>
        </div>
      )}
    </div>
  );
}
