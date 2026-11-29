// ─── Layout editor context (Phase 4d, plan §5, D12) ─────────────────────────
// One editable document per open layout version, shared by the board and the
// saved-layout AI Suggest page (4d-5): Phase 4b reducer (edits, undo / redo,
// dirty), live engine evaluation, save with conflict handling, and the AI
// Suggest worker, so a run and its results survive switching views (D12).
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type MutableRefObject } from "react";
import { useLayoutDocument } from "../hooks/useLayoutDocument.ts";
import { useLiveEvaluation } from "../hooks/useLiveEvaluation.ts";
import { useMediaQuery, PHONE_QUERY } from "../hooks/useMediaQuery.ts";
import { useOptimizerWorker } from "../hooks/useOptimizerWorker.ts";
import type { OptimizerClient, OptimizerState } from "../services/line-balancing/optimizerClient.ts";
import { browserLayoutService } from "../services/line-balancing/layoutDocument.service.ts";
import { compareWithApproved, type ApprovalComparison } from "../utils/line-balancing/evaluationContext.ts";
import type { LayoutEvaluation } from "../utils/line-balancing/layoutEvaluation.ts";
import type { LayoutDocument, LoadedDocument, RepositoryError } from "../types/pre-production/lineBalancingUi.types.ts";

export type SaveStatus =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; at: string; unchanged: boolean }
  | { kind: "error"; error: RepositoryError }
  | { kind: "conflict"; stored: LayoutDocument | null; message: string };

type Editor = ReturnType<typeof useLayoutDocument>;

export interface LayoutEditorValue extends Editor {
  loaded: LoadedDocument;
  evaluation: LayoutEvaluation;
  /** The version is approved: nothing can be edited (4b immutability). */
  approved: boolean;
  /** Phone width: the board is read-only (plan decision 6). */
  phone: boolean;
  /** Edits allowed in this view. */
  editable: boolean;
  approvalComparison: ApprovalComparison | null;
  save: () => Promise<void>;
  saveStatus: SaveStatus;
  clearSaveStatus: () => void;
  /** Another tab changed this version in storage after it was loaded. */
  changedElsewhere: boolean;
  service: ReturnType<typeof browserLayoutService>;
  /** Set right before a deliberate navigation whose unsaved edits were already handled (e.g. saved as a copy). */
  leaveAllowed: MutableRefObject<boolean>;
  /** Saved-layout AI Suggest (4d-5): one worker client for this open version. */
  suggest: {
    state: OptimizerState;
    client: OptimizerClient;
    /** G6: workstations key of the latest run's request (null before any run). */
    runWorkstationsKey: string | null;
    setRunWorkstationsKey: (key: string | null) => void;
  };
}

const Ctx = createContext<LayoutEditorValue | null>(null);

export function LayoutEditorProvider({ loaded, children }: { loaded: LoadedDocument; children: ReactNode }) {
  const editor = useLayoutDocument(loaded.doc);
  const evaluation = useLiveEvaluation(editor.doc);
  const phone = useMediaQuery(PHONE_QUERY);
  const service = useMemo(() => browserLayoutService(), []);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({ kind: "idle" });
  const [changedElsewhere, setChangedElsewhere] = useState(false);
  const leaveAllowed = useRef(false);
  const optimizer = useOptimizerWorker();
  const [runWorkstationsKey, setRunWorkstationsKey] = useState<string | null>(null);
  const approved = editor.doc.status === "approved";
  const approvalComparison = useMemo(() => (approved ? compareWithApproved(editor.doc, evaluation) : null), [approved, editor.doc, evaluation]);
  const { doc, markSaved } = editor;

  const save = useCallback(async () => {
    if (approved) return;
    setSaveStatus({ kind: "saving" });
    const r = await service.saveDraft(doc, doc.revision);
    if (r.ok) {
      markSaved(r.value.doc);
      setChangedElsewhere(false);
      setSaveStatus({ kind: "saved", at: r.value.doc.updatedAt, unchanged: r.value.status === "unchanged" });
    } else if (r.error.code === "CONFLICT") {
      setSaveStatus({ kind: "conflict", stored: r.error.stored ?? null, message: r.error.message });
    } else {
      setSaveStatus({ kind: "error", error: r.error });
    }
  }, [approved, doc, markSaved, service]);

  // Warn early when another tab writes this version (nothing is reloaded automatically).
  useEffect(() => {
    const key = `nlb.layout.${loaded.doc.versionId}`;
    const onStorage = (e: StorageEvent) => {
      if (e.key === key) setChangedElsewhere(true);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [loaded.doc.versionId]);

  const value: LayoutEditorValue = {
    ...editor,
    loaded,
    evaluation,
    approved,
    phone,
    editable: !approved && !phone,
    approvalComparison,
    save,
    saveStatus,
    clearSaveStatus: () => setSaveStatus({ kind: "idle" }),
    changedElsewhere,
    service,
    leaveAllowed,
    suggest: { state: optimizer.state, client: optimizer.client, runWorkstationsKey, setRunWorkstationsKey },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLayoutEditor(): LayoutEditorValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLayoutEditor must be used inside LayoutEditorProvider");
  return v;
}
