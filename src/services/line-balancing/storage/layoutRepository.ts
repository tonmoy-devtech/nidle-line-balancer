// ─── Layout repository interface (Phase 4b) ─────────────────────────────────
// What the layout service depends on. LocalLayoutRepository implements it over
// localStorage now; an API repository can implement it over NIDLE later.

import type { LayoutDocument, LayoutSummary, LoadedDocument, Result } from "../../../types/pre-production/lineBalancingUi.types.ts";

/** One stored record as found by a scan. Unreadable and unsupported records keep their raw text. */
export interface ScanEntry {
  key: string;
  versionId: string;
  state: "ok" | "unsupported" | "unreadable";
  raw: string;
  doc: LayoutDocument | null;
  migratedFrom: number | null;
  storedVersion: number | null;
  reason: string | null;
  issues: string[];
}

export interface StorageHealth {
  available: boolean;
  unavailableReason: string | null;
  readOnly: boolean;
  readOnlyReason: string | null;
  /** Characters used by this app's keys. */
  usedChars: number;
  /** Characters used by every key of this origin. */
  totalUsedChars: number;
  assumedQuotaChars: number;
  recordCount: number;
  readableCount: number;
  migratedCount: number;
  approvedCount: number;
  draftCount: number;
  unreadable: ScanEntry[];
  unsupported: ScanEntry[];
  indexProblem: string | null;
  lifecycleProblem: string | null;
  storeFormatProblem: string | null;
  premigrationBackups: number;
  damagedBackups: number;
}

export interface LayoutRepository {
  list(): Result<{ summaries: LayoutSummary[]; problems: ScanEntry[]; indexRepaired: string | null }>;
  scan(): Result<ScanEntry[]>;
  get(versionId: string): Result<LoadedDocument>;
  getRaw(versionId: string): Result<string | null>;
  /** Adds a NEW version; refused if the id exists. */
  insert(doc: LayoutDocument): Result<LayoutDocument>;
  /** Compare-and-set replacement of a draft at `expectedRevision`. */
  replaceDraft(next: LayoutDocument, expectedRevision: number): Result<LayoutDocument>;
  removeDraft(versionId: string): Result<null>;
  setArchived(versionId: string, archived: boolean): Result<null>;
  archivedIds(): Result<string[]>;
  /** Backup import: adds raw records all-or-nothing; never overwrites. */
  insertRawBatch(
    records: readonly { versionId: string; text: string; doc: LayoutDocument; storedVersion: number }[],
    archived: readonly string[],
  ): Result<null>;
  health(): Result<StorageHealth>;
}
