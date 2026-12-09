// ─── Building layout documents (Phase 4b) ───────────────────────────────────
// Pure constructors. Ids and timestamps are passed in, so results are
// deterministic and testable. Inputs are deep-copied, so a document never
// shares objects with the dataset or an optimizer result.

import type { LayoutInput } from "../../types/pre-production/lineBalancing.types.ts";
import type { LayoutAlternative, OptimizerInput, ProvisionalRules } from "../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { StyleRecord } from "../../types/pre-production/lineBalancingData.types.ts";
import type {
  ChangeLogEntry,
  EvaluationContextSnapshot,
  LayoutDocument,
  LayoutOrigin,
} from "../../types/pre-production/lineBalancingUi.types.ts";
import { snapshotContext } from "./evaluationContext.ts";

export interface NewDocumentParams {
  layoutId: string;
  versionId: string;
  /** ISO 8601 */
  at: string;
  name: string;
  style: Pick<StyleRecord, "id" | "styleNo" | "item">;
  lineId: string;
  rules: ProvisionalRules;
  context: EvaluationContextSnapshot;
  /** Optional text appended to the "created" change-log entry (e.g. resource overrides, Phase 4c D8). */
  creationNote?: string;
}

export const styleLabelOf = (style: Pick<StyleRecord, "styleNo" | "item">): string => `${style.styleNo} · ${style.item}`;

export function logEntry(at: string, kind: ChangeLogEntry["kind"], message: string, extra: Partial<Omit<ChangeLogEntry, "at" | "kind" | "message">> = {}): ChangeLogEntry {
  return { at, kind, message, wsId: null, section: null, value: null, newValue: null, seqs: null, versionId: null, ...extra };
}

/** A new draft (version 1, current schema) holding `layout` exactly. */
export function newDocument(layout: LayoutInput, origin: LayoutOrigin, p: NewDocumentParams): LayoutDocument {
  return {
    schemaVersion: 3,
    layoutId: p.layoutId,
    versionId: p.versionId,
    versionNo: 1,
    parentVersionId: null,
    status: "draft",
    revision: 1,
    name: p.name,
    styleId: p.style.id,
    styleLabel: styleLabelOf(p.style),
    lineId: p.lineId,
    dataSource: "simulated",
    origin: { ...origin },
    layout: structuredClone(layout),
    rules: structuredClone(p.rules),
    context: structuredClone(p.context),
    manualSmvReviews: [],
    changeLog: [logEntry(p.at, "created", `Created (${origin.kind === "manual" ? "manual layout" : `origin: ${origin.kind}`}).${p.creationNote ? ` ${p.creationNote}` : ""}`, { versionId: origin.sourceVersionId })],
    approval: null,
    createdAt: p.at,
    updatedAt: p.at,
  };
}

/** A draft from an AI Suggest alternative (origin = its objective). */
export function documentFromAlternative(alternative: LayoutAlternative, p: NewDocumentParams): LayoutDocument | null {
  if (!alternative.layout) return null;
  return newDocument(alternative.layout, { kind: alternative.objective, sourceVersionId: null }, p);
}

/** An empty layout (no workstations yet) for a style, as the board starts it. */
export function emptyLayoutFor(input: OptimizerInput): LayoutInput {
  return {
    ob: structuredClone(input.ob),
    workstations: [],
    mergeConfigs: [],
    settings: { ...input.settings },
    performance: { operationHistory: structuredClone(input.operationHistory), machineSkills: structuredClone(input.machineSkills) },
    availableOperatorIds: input.operators.filter((o) => o.present).map((o) => o.id),
  };
}

/** Context snapshot + rules for a style/line, from the optimizer input built for it. */
export function contextFor(input: OptimizerInput): EvaluationContextSnapshot {
  return snapshotContext(input);
}

/**
 * New draft from an existing version (edit an approved version, or restore an
 * older one). Content is copied exactly; the source is not touched.
 */
export function draftFromVersion(
  source: LayoutDocument,
  p: { versionId: string; versionNo: number; at: string; purpose: "edit" | "restore" },
): LayoutDocument {
  const message = p.purpose === "edit"
    ? `New draft v${p.versionNo} created from approved v${source.versionNo} for editing.`
    : `Restored from v${source.versionNo} (${source.status}) as draft v${p.versionNo}.`;
  return {
    ...structuredClone(source),
    versionId: p.versionId,
    versionNo: p.versionNo,
    parentVersionId: source.versionId,
    status: "draft",
    revision: 1,
    origin: { kind: "restore", sourceVersionId: source.versionId },
    approval: null,
    changeLog: [...structuredClone(source.changeLog), logEntry(p.at, "restored", message, { versionId: source.versionId })],
    createdAt: p.at,
    updatedAt: p.at,
  };
}

/** A copy in a NEW lineage (save as copy, or an import whose id conflicts). */
export function copyOfVersion(
  source: LayoutDocument,
  p: { layoutId: string; versionId: string; at: string; name: string; kind: "copy" | "import" },
): LayoutDocument {
  const approvedNote = source.approval
    ? ` The source was approved by ${source.approval.by} at ${source.approval.at}; the copy is a draft.`
    : "";
  const message = p.kind === "copy"
    ? `Copied from v${source.versionNo} of layout ${source.layoutId}.${approvedNote}`
    : `Imported as a copy of v${source.versionNo} of layout ${source.layoutId}, because its id already existed with different content.${approvedNote}`;
  return {
    ...structuredClone(source),
    layoutId: p.layoutId,
    versionId: p.versionId,
    versionNo: 1,
    parentVersionId: null,
    status: "draft",
    revision: 1,
    name: p.name,
    origin: { kind: p.kind, sourceVersionId: source.versionId },
    approval: null,
    changeLog: [...structuredClone(source.changeLog), logEntry(p.at, p.kind === "copy" ? "copied" : "imported", message, { versionId: source.versionId })],
    createdAt: p.at,
    updatedAt: p.at,
  };
}
