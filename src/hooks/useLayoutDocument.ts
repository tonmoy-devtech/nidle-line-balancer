// Editor state for one layout document (Phase 4b): pure edits, D9 Manual SMV
// confirmation, undo / redo (50 steps). A thin wrapper; the logic is the
// unit-tested layoutDocumentReducer.
import { useCallback, useMemo, useReducer } from "react";
import { initEditor, isDirty, layoutDocumentReducer } from "../utils/line-balancing/layoutDocumentReducer.ts";
import type { LayoutEdit } from "../utils/line-balancing/layoutEdits.ts";
import type { LayoutDocument, SectionKind } from "../types/pre-production/lineBalancingUi.types.ts";

const now = () => new Date().toISOString();

export function useLayoutDocument(initial: LayoutDocument) {
  const [state, dispatch] = useReducer(layoutDocumentReducer, initial, initEditor);
  const edit = useCallback((e: LayoutEdit) => dispatch({ type: "edit", edit: e, at: now() }), []);
  const confirmManualSmv = useCallback((wsId: string, section: SectionKind) => dispatch({ type: "confirmManualSmv", wsId, section, at: now() }), []);
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);
  const load = useCallback((doc: LayoutDocument) => dispatch({ type: "load", doc }), []);
  const markSaved = useCallback((doc: LayoutDocument) => dispatch({ type: "saved", doc }), []);
  const rename = useCallback((name: string) => dispatch({ type: "rename", name }), []);
  const reject = useCallback((code: string, reason: string) => dispatch({ type: "reject", code, reason }), []);
  const dirty = useMemo(() => isDirty(state), [state]);
  return {
    doc: state.doc,
    lastEffects: state.lastEffects,
    lastError: state.lastError,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    dirty,
    edit,
    confirmManualSmv,
    undo,
    redo,
    load,
    markSaved,
    rename,
    reject,
  };
}
