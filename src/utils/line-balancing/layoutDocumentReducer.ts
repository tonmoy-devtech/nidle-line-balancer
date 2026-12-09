// ─── Layout editor state: edits, D9 reviews, undo / redo (Phase 4b) ─────────
// Pure reducer. Undo history holds the COMPLETE editable content (layout,
// Manual SMV reviews, change log), so undo/redo restores the exact earlier
// state; the live evaluation is derived from it and recalculates on change.
// Spec: docs/phase-4/phase-4b-scope.md §8, D9 as approved.

import { applyEdit, type EditEffect, type LayoutEdit } from "./layoutEdits.ts";
import { logEntry } from "./layoutDocumentFactory.ts";
import { canonicalJson } from "../../services/line-balancing/storage/canonicalJson.ts";
import type {
  ChangeLogEntry,
  DocumentContent,
  LayoutDocument,
  ManualSmvReview,
  SectionKind,
} from "../../types/pre-production/lineBalancingUi.types.ts";

export const UNDO_LIMIT = 50;

export interface EditorState {
  doc: LayoutDocument;
  past: DocumentContent[];
  future: DocumentContent[];
  /** Content key of the last saved / loaded version (for `dirty`). */
  savedKey: string;
  lastEffects: EditEffect[];
  lastError: { code: string; reason: string } | null;
}

export type EditorAction =
  | { type: "edit"; edit: LayoutEdit; at: string }
  | { type: "confirmManualSmv"; wsId: string; section: SectionKind; at: string }
  | { type: "rename"; name: string }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "load"; doc: LayoutDocument }
  | { type: "saved"; doc: LayoutDocument }
  /** A board rule refused an edit before dispatch: shown like any refusal, nothing changes. */
  | { type: "reject"; code: string; reason: string };

export const contentOf = (doc: LayoutDocument): DocumentContent => ({
  layout: doc.layout,
  manualSmvReviews: doc.manualSmvReviews,
  changeLog: doc.changeLog,
  name: doc.name,
});

export const editorContentKey = (doc: LayoutDocument): string => canonicalJson(contentOf(doc));

export function initEditor(doc: LayoutDocument): EditorState {
  return { doc, past: [], future: [], savedKey: editorContentKey(doc), lastEffects: [], lastError: null };
}

export const isDirty = (state: EditorState): boolean => editorContentKey(state.doc) !== state.savedKey;

const sameSeqs = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sectionWord = (s: SectionKind) => (s === "assign" ? "assigned" : "support");

/**
 * D9: turns Manual SMV effects into pending reviews and change-log entries.
 * Membership change → review raised / updated (or cleared when it returns to
 * the confirmed set); section emptied → review dropped and logged;
 * new value typed → review resolved as "replaced". Phase 4d-5: an applied AI
 * Suggest alternative is logged as "suggestApplied".
 */
export function applyReviewEffects(
  reviews: readonly ManualSmvReview[],
  log: readonly ChangeLogEntry[],
  effects: readonly EditEffect[],
  at: string,
): { reviews: ManualSmvReview[]; log: ChangeLogEntry[] } {
  let nextReviews = [...reviews];
  const nextLog = [...log];
  const find = (wsId: string, section: SectionKind) => nextReviews.find((r) => r.wsId === wsId && r.section === section);
  const without = (wsId: string, section: SectionKind) => nextReviews.filter((r) => !(r.wsId === wsId && r.section === section));

  for (const e of effects) {
    if (e.kind === "manualSmvMembership") {
      const existing = find(e.wsId, e.section);
      if (existing && sameSeqs(existing.confirmedSeqs, e.currentSeqs)) {
        nextReviews = without(e.wsId, e.section);
        nextLog.push(logEntry(at, "manualSmvReviewCleared", `${sectionWord(e.section)} section of ${e.wsId}: back to the operations M-SMV ${e.value} was set for; no confirmation needed.`, { wsId: e.wsId, section: e.section, value: e.value, seqs: e.currentSeqs }));
      } else if (existing) {
        nextReviews = nextReviews.map((r) => (r === existing ? { ...r, currentSeqs: e.currentSeqs } : r));
        nextLog.push(logEntry(at, "manualSmvReviewUpdated", e.message, { wsId: e.wsId, section: e.section, value: e.value, seqs: e.currentSeqs }));
      } else {
        nextReviews = [...nextReviews, { wsId: e.wsId, section: e.section, value: e.value, confirmedSeqs: e.previousSeqs, currentSeqs: e.currentSeqs }];
        nextLog.push(logEntry(at, "manualSmvReviewRaised", e.message, { wsId: e.wsId, section: e.section, value: e.value, seqs: e.currentSeqs }));
      }
    } else if (e.kind === "manualSmvSectionEmptied") {
      nextReviews = without(e.wsId, e.section);
      nextLog.push(logEntry(at, "manualSmvDropped", e.message, { wsId: e.wsId, section: e.section, value: e.value, seqs: e.previousSeqs }));
    } else if (e.kind === "obSmvChanged") {
      nextLog.push(logEntry(at, "obSmvChanged", e.message, { value: e.previousValue, newValue: e.value, seqs: [e.seq] }));
    } else if (e.kind === "suggestApplied") {
      // Phase 4d-5 (D14): applying an AI Suggest alternative is a notable, persisted event.
      nextLog.push(logEntry(at, "suggestApplied", e.message));
    } else if (e.kind === "manualSmvSet") {
      const existing = find(e.wsId, e.section);
      if (existing) {
        nextReviews = without(e.wsId, e.section);
        nextLog.push(logEntry(at, "manualSmvReplaced", `${e.message} Replaces the unconfirmed value ${existing.value}.`, { wsId: e.wsId, section: e.section, value: existing.value, newValue: e.value, seqs: existing.currentSeqs }));
      }
    }
  }
  return { reviews: nextReviews, log: nextLog };
}

const containsReplace = (edit: LayoutEdit): boolean =>
  edit.kind === "replaceLayout" || (edit.kind === "batch" && edit.edits.some(containsReplace));

function pushHistory(state: EditorState): DocumentContent[] {
  const past = [...state.past, contentOf(state.doc)];
  return past.length > UNDO_LIMIT ? past.slice(past.length - UNDO_LIMIT) : past;
}

export function layoutDocumentReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "load":
      return initEditor(action.doc);

    case "saved":
      return { ...state, doc: action.doc, savedKey: editorContentKey(action.doc), lastError: null };

    case "reject":
      return { ...state, lastEffects: [], lastError: { code: action.code, reason: action.reason } };

    case "edit": {
      if (state.doc.status === "approved") {
        return { ...state, lastEffects: [], lastError: { code: "IMMUTABLE", reason: "This version is approved and cannot be edited. Create a new draft from it." } };
      }
      // Phase 4d-5 (G7): an alternative is never applied while a Manual SMV awaits confirmation (D9).
      if (containsReplace(action.edit) && state.doc.manualSmvReviews.length > 0) {
        return { ...state, lastEffects: [], lastError: { code: "UNRESOLVED_REVIEWS", reason: "Confirm or replace the Manual SMV values waiting for confirmation before applying an AI Suggest alternative. Nothing was changed." } };
      }
      const result = applyEdit(state.doc.layout, action.edit);
      if (!result.ok) return { ...state, lastEffects: [], lastError: { code: result.code, reason: result.reason } };
      const { reviews, log } = applyReviewEffects(state.doc.manualSmvReviews, state.doc.changeLog, result.effects, action.at);
      return {
        ...state,
        doc: { ...state.doc, layout: result.layout, manualSmvReviews: reviews, changeLog: log },
        past: pushHistory(state),
        future: [],
        lastEffects: result.effects,
        lastError: null,
      };
    }

    case "confirmManualSmv": {
      if (state.doc.status === "approved") {
        return { ...state, lastEffects: [], lastError: { code: "IMMUTABLE", reason: "This version is approved and cannot be edited." } };
      }
      const review = state.doc.manualSmvReviews.find((r) => r.wsId === action.wsId && r.section === action.section);
      if (!review) return { ...state, lastEffects: [], lastError: { code: "NOT_FOUND", reason: "There is no Manual SMV waiting for confirmation on that section." } };
      const ws = state.doc.layout.workstations.find((w) => w.id === review.wsId);
      const entry = logEntry(
        action.at,
        "manualSmvConfirmed",
        `${ws ? `WS${ws.no}` : review.wsId} ${sectionWord(review.section)} M-SMV ${review.value} confirmed for operations [${review.currentSeqs.join(", ")}] (was set for [${review.confirmedSeqs.join(", ")}]).`,
        { wsId: review.wsId, section: review.section, value: review.value, seqs: review.currentSeqs },
      );
      return {
        ...state,
        doc: { ...state.doc, manualSmvReviews: state.doc.manualSmvReviews.filter((r) => r !== review), changeLog: [...state.doc.changeLog, entry] },
        past: pushHistory(state),
        future: [],
        lastEffects: [],
        lastError: null,
      };
    }

    case "rename": {
      if (state.doc.status === "approved") {
        return { ...state, lastEffects: [], lastError: { code: "IMMUTABLE", reason: "This version is approved and cannot be renamed. Create a draft to edit it." } };
      }
      // Kept exactly as typed; only a blank name is refused (a layout needs a name).
      if (action.name.trim() === "") return { ...state, lastEffects: [], lastError: { code: "INVALID_ARGUMENT", reason: "Enter a layout name." } };
      if (action.name === state.doc.name) return { ...state, lastError: null };
      return {
        ...state,
        doc: { ...state.doc, name: action.name },
        past: pushHistory(state),
        future: [],
        lastEffects: [{ kind: "note", message: `Renamed to "${action.name}".` }],
        lastError: null,
      };
    }

    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        ...state,
        doc: { ...state.doc, ...previous },
        past: state.past.slice(0, -1),
        future: [contentOf(state.doc), ...state.future],
        lastEffects: [],
        lastError: null,
      };
    }

    case "redo": {
      const next = state.future[0];
      if (!next) return state;
      return {
        ...state,
        doc: { ...state.doc, ...next },
        past: pushHistory(state),
        future: state.future.slice(1),
        lastEffects: [],
        lastError: null,
      };
    }
  }
}
