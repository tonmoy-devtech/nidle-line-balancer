// ─── Layout document (Phase 4b) ─────────────────────────────────────────────
// One stored VERSION of one layout. `layout` is exactly the engine input; the
// rest is version, approval, provenance and the master-data snapshot needed to
// re-evaluate the layout later with the same result.
// Spec: docs/phase-4/phase-4b-scope.md §2.

import type { LayoutInput } from "./lineBalancing.types.ts";
import type { OptimizationObjective, ProvisionalRules } from "./lineBalancingOptimizer.types.ts";

/**
 * Schema history: v1 (Phase 4b); v2 (Phase 4d-5) = v1 + change-log kind
 * "suggestApplied" + optional `Workstation.techDetails`; v3 (engine 1.1.0) =
 * v2 + change-log kind "obSmvChanged" + optional `rules.allowMissingSkill`.
 * Each step is a pure version bump (every older document is a valid newer one).
 */
export const CURRENT_SCHEMA_VERSION = 3;

export type LayoutStatus = "draft" | "approved";

export type OriginKind = "manual" | OptimizationObjective | "whatIf" | "restore" | "import" | "copy";

export interface LayoutOrigin {
  kind: OriginKind;
  /** The version this one was derived from (restore / import / copy), else null. */
  sourceVersionId: string | null;
}

export interface OperatorSnapshot {
  id: string;
  name: string;
  present: boolean;
  trainedOperations: string[];
}

/** Master data needed to rebuild the engine's ConstraintContext (plain JSON). */
export interface EvaluationContextSnapshot {
  machineInventory: Record<string, number> | null;
  helperMachineTypes: string[];
  operators: OperatorSnapshot[];
}

/** Headline engine results stored at approval (decision D7). */
export interface ApprovedKpiSnapshot {
  feasible: boolean;
  layoutMP: number;
  distinctOperators: number;
  bottleneckWorkload: number | null;
  standardPaceOutput: number | null;
  plannedOutput: number | null;
  predictedOutput: number | null;
  balanceEfficiencyPct: number | null;
  plannedLineEfficiencyPct: number | null;
  predictedLineEfficiencyPct: number | null;
  minuteViolationCount: number;
  metricErrorCount: number;
  constraintErrorCount: number;
}

export interface ApprovalRecord {
  /** Typed approver name (an approval record, not authentication). */
  by: string;
  note: string;
  /** ISO 8601 */
  at: string;
  engineVersion: string;
  kpiSnapshot: ApprovedKpiSnapshot;
}

export type SectionKind = "assign" | "support";

/**
 * D9: a section's membership changed while it carries a Manual SMV. The typed
 * value is kept, but it is unconfirmed for the new membership until the user
 * confirms it or enters a replacement. Blocks AI Suggest and approval.
 */
export interface ManualSmvReview {
  wsId: string;
  section: SectionKind;
  /** The retained typed M-SMV (min/pc). */
  value: number;
  /** Membership the value was last valid / confirmed for (sorted seqs). */
  confirmedSeqs: number[];
  /** Membership now (sorted seqs). */
  currentSeqs: number[];
}

export type ChangeLogKind =
  | "created"
  | "restored"
  | "copied"
  | "imported"
  | "approved"
  | "manualSmvReviewRaised"
  | "manualSmvReviewUpdated"
  | "manualSmvConfirmed"
  | "manualSmvReplaced"
  | "manualSmvReviewCleared"
  | "manualSmvDropped"
  /** Schema v2 (D14): an AI Suggest alternative replaced the workstations of this draft. */
  | "suggestApplied"
  /** Schema v3: an OB operation's SMV was edited (value = before, newValue = after, seqs = [seq]). */
  | "obSmvChanged";

/** Persisted change history (notable events only; every edit is in undo history). */
export interface ChangeLogEntry {
  /** ISO 8601 */
  at: string;
  kind: ChangeLogKind;
  message: string;
  wsId: string | null;
  section: SectionKind | null;
  /** M-SMV involved (the retained / previous value); for obSmvChanged the OB SMV before. */
  value: number | null;
  /** Replacement M-SMV; for obSmvChanged the OB SMV after. */
  newValue: number | null;
  /** Section membership at the time. */
  seqs: number[] | null;
  /** Related version (source / approved). */
  versionId: string | null;
}

export interface LayoutDocument {
  schemaVersion: 3;
  /** Lineage id, the same across versions. */
  layoutId: string;
  /** Unique per version; the storage key. */
  versionId: string;
  versionNo: number;
  parentVersionId: string | null;
  status: LayoutStatus;
  /** Draft save counter (optimistic concurrency). */
  revision: number;
  name: string;
  styleId: string;
  styleLabel: string;
  lineId: string;
  dataSource: "simulated";
  origin: LayoutOrigin;
  layout: LayoutInput;
  rules: ProvisionalRules;
  context: EvaluationContextSnapshot;
  manualSmvReviews: ManualSmvReview[];
  changeLog: ChangeLogEntry[];
  approval: ApprovalRecord | null;
  /** ISO 8601 */
  createdAt: string;
  updatedAt: string;
}

/** Fields an editor may change (and undo / redo restores); everything else is version metadata. */
export interface DocumentContent {
  layout: LayoutInput;
  manualSmvReviews: ManualSmvReview[];
  changeLog: ChangeLogEntry[];
  /** Phase 4d D18: renaming is undoable and saved with `saveDraft` (no new version). */
  name: string;
}

// ─── Repository results ─────────────────────────────────────────────────────

export type RepositoryErrorCode =
  | "STORAGE_UNAVAILABLE"
  | "QUOTA_EXCEEDED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "IMMUTABLE"
  | "DRAFT_EXISTS"
  | "INVALID_DOCUMENT"
  | "NOT_FEASIBLE"
  | "UNRESOLVED_REVIEWS"
  | "UNSUPPORTED_SCHEMA"
  | "UNREADABLE"
  | "IMPORT_REJECTED";

export interface RepositoryError {
  code: RepositoryErrorCode;
  message: string;
  /** Validation paths, blocking issues, … */
  details: string[];
  /** For CONFLICT: the stored document. For DRAFT_EXISTS: the open draft's id. */
  stored?: LayoutDocument;
  draftVersionId?: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: RepositoryError };

/** Lightweight listing row (from the index cache or a scan). */
export interface LayoutSummary {
  versionId: string;
  layoutId: string;
  versionNo: number;
  status: LayoutStatus;
  revision: number;
  name: string;
  styleId: string;
  styleLabel: string;
  lineId: string;
  updatedAt: string;
  schemaVersion: number;
  archived: boolean;
}

export interface LoadedDocument {
  doc: LayoutDocument;
  /** Stored schema version when the record was migrated on read, else null. */
  migratedFrom: number | null;
  archived: boolean;
}
