// ─── Layout document service (Phase 4b) ─────────────────────────────────────
// Versioned save/load over a LayoutRepository (localStorage now, NIDLE API
// later). Promise API, like the nidle services. Rules enforced here:
//   • drafts save in place with a revision counter; identical saves write nothing;
//     a stale revision is a CONFLICT (another tab), never an overwrite;
//   • approved versions are immutable; editing one creates a new draft;
//   • at most one open draft per layout lineage (DRAFT_EXISTS);
//   • approval re-runs the engine and needs a feasible layout and no
//     unconfirmed Manual SMV (D9).
// Spec: docs/phase-4/phase-4b-scope.md §4.

import type {
  ApprovalRecord,
  LayoutDocument,
  LayoutSummary,
  LoadedDocument,
  Result,
} from "../../types/pre-production/lineBalancingUi.types.ts";
import { findNonJsonValues, validateLayoutDocument } from "../../schemas/line-balancing/layoutDocument.schema.ts";
import { ENGINE_VERSION } from "../../utils/line-balancing/lineBalancingConstants.ts";
import { approvedKpiSnapshot, evaluateDocument } from "../../utils/line-balancing/evaluationContext.ts";
import { approvalBlockers } from "../../utils/line-balancing/layoutReadiness.ts";
import { copyOfVersion, draftFromVersion, logEntry } from "../../utils/line-balancing/layoutDocumentFactory.ts";
import { canonicalJson } from "./storage/canonicalJson.ts";
import { browserStore } from "./storage/keyValueStore.ts";
import { fail, LocalLayoutRepository } from "./storage/localLayoutRepository.ts";
import type { LayoutRepository, ScanEntry, StorageHealth } from "./storage/layoutRepository.ts";
import {
  commitImport,
  exportBackup,
  previewImport,
  type BackupExport,
  type ImportPreview,
  type ImportResult,
} from "./storage/backup.ts";

export interface ServiceDeps {
  repo: LayoutRepository;
  /** ISO 8601 "now". */
  clock: () => string;
  /** Unique id (storage-key safe). */
  newId: () => string;
}

/** 128 random bits as hex. Uses getRandomValues, which works on plain-HTTP LAN pages too. */
export function randomId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type SaveOutcome = { status: "saved" | "unchanged"; doc: LayoutDocument };

/** Fields a save may not change (they identify the version or its history). */
const IDENTITY_FIELDS = [
  "schemaVersion",
  "layoutId",
  "versionId",
  "versionNo",
  "parentVersionId",
  "status",
  "styleId",
  "lineId",
  "dataSource",
  "origin",
  "approval",
  "createdAt",
] as const;

/** Everything except the save counter and its timestamp. */
export const contentKey = (doc: LayoutDocument): string => {
  const { revision: _r, updatedAt: _u, ...rest } = doc;
  return canonicalJson(rest);
};

export function checkStorable(doc: unknown): Result<LayoutDocument> {
  const nonJson = findNonJsonValues(doc);
  if (nonJson.length > 0) {
    return fail("INVALID_DOCUMENT", "The layout contains values that cannot be saved exactly. Nothing was written.", { details: nonJson });
  }
  const valid = validateLayoutDocument(doc);
  if (!valid.ok) return fail("INVALID_DOCUMENT", "The layout does not match the document schema. Nothing was written.", { details: valid.issues });
  return { ok: true, value: valid.doc };
}

/** Synchronous core (used by the Promise facade and by tests). */
export function createLayoutDocumentCore(deps: ServiceDeps) {
  const { repo, clock } = deps;

  const freshId = (): string => {
    for (let i = 0; i < 5; i++) {
      const id = deps.newId();
      const existing = repo.getRaw(id);
      if (existing.ok && existing.value === null) return id;
    }
    throw new Error("Could not generate a unique id.");
  };

  const lineage = (layoutId: string): Result<LayoutSummary[]> => {
    const listed = repo.list();
    if (!listed.ok) return listed;
    return { ok: true, value: listed.value.summaries.filter((s) => s.layoutId === layoutId) };
  };

  const openDraftIn = (layoutId: string): Result<LayoutSummary | null> => {
    const l = lineage(layoutId);
    if (!l.ok) return l;
    return { ok: true, value: l.value.find((s) => s.status === "draft") ?? null };
  };

  return {
    list(): Result<{ summaries: LayoutSummary[]; problems: ScanEntry[]; indexRepaired: string | null }> {
      return repo.list();
    },

    get(versionId: string): Result<LoadedDocument> {
      return repo.get(versionId);
    },

    /** Stores a NEW draft v1 (from the factory). */
    create(doc: LayoutDocument): Result<LayoutDocument> {
      const checked = checkStorable(doc);
      if (!checked.ok) return checked;
      if (doc.status !== "draft" || doc.approval !== null || doc.versionNo !== 1 || doc.revision !== 1) {
        return fail("INVALID_DOCUMENT", "A new layout must be an unapproved draft v1 at revision 1.");
      }
      const draft = openDraftIn(doc.layoutId);
      if (!draft.ok) return draft;
      if (draft.value) return fail("DRAFT_EXISTS", "This layout already has an open draft.", { draftVersionId: draft.value.versionId });
      return repo.insert(doc);
    },

    /**
     * Saves a draft in place. `expectedRevision` is the revision the editor
     * loaded (or last saved). Identical content → "unchanged", nothing written.
     */
    saveDraft(doc: LayoutDocument, expectedRevision: number): Result<SaveOutcome> {
      const checked = checkStorable(doc);
      if (!checked.ok) return checked;
      const loaded = repo.get(doc.versionId);
      if (!loaded.ok) return loaded;
      const stored = loaded.value.doc;
      if (stored.status !== "draft") {
        return fail("IMMUTABLE", `Version ${stored.versionNo} is approved and cannot be changed. Create a new draft from it instead.`);
      }
      const changed = IDENTITY_FIELDS.filter((f) => canonicalJson(doc[f]) !== canonicalJson(stored[f]));
      if (changed.length > 0) {
        return fail("INVALID_DOCUMENT", "A save cannot change a version's identity or history fields. Nothing was written.", { details: changed.map((f) => `${f} differs from the stored version`) });
      }
      if (contentKey(doc) === contentKey(stored)) return { ok: true, value: { status: "unchanged", doc: stored } };
      if (stored.revision !== expectedRevision) {
        return fail("CONFLICT", `This draft was saved elsewhere (another tab?) at revision ${stored.revision}; you were editing revision ${expectedRevision}. Nothing was overwritten.`, { stored });
      }
      const next: LayoutDocument = { ...doc, revision: expectedRevision + 1, updatedAt: clock() };
      const written = repo.replaceDraft(next, expectedRevision);
      if (!written.ok) return written;
      return { ok: true, value: { status: "saved", doc: next } };
    },

    /** Approves the STORED draft at `expectedRevision` (unsaved edits must be saved first). */
    approve(versionId: string, expectedRevision: number, approver: { by: string; note: string }): Result<LayoutDocument> {
      const loaded = repo.get(versionId);
      if (!loaded.ok) return loaded;
      const doc = loaded.value.doc;
      if (doc.status !== "draft") return fail("IMMUTABLE", "This version is already approved.");
      if (doc.revision !== expectedRevision) {
        return fail("CONFLICT", `The stored draft is at revision ${doc.revision}, not ${expectedRevision}. Reload it before approving.`, { stored: doc });
      }
      if (approver.by.trim() === "") return fail("INVALID_DOCUMENT", "Enter the approver's name.");
      const evaluation = evaluateDocument(doc);
      const blockers = approvalBlockers(doc, evaluation);
      const unconfirmed = blockers.filter((b) => b.code === "MANUAL_SMV_UNCONFIRMED");
      if (unconfirmed.length > 0) {
        return fail("UNRESOLVED_REVIEWS", "A Manual SMV must be confirmed or replaced before approval.", { details: unconfirmed.map((b) => b.message) });
      }
      if (!evaluation.feasible) {
        return fail("NOT_FEASIBLE", "Only a feasible layout can be approved.", { details: blockers.map((b) => b.message) });
      }
      const at = clock();
      const approval: ApprovalRecord = { by: approver.by, note: approver.note, at, engineVersion: ENGINE_VERSION, kpiSnapshot: approvedKpiSnapshot(evaluation) };
      const next: LayoutDocument = {
        ...doc,
        status: "approved",
        approval,
        revision: doc.revision + 1,
        updatedAt: at,
        changeLog: [...doc.changeLog, logEntry(at, "approved", `Approved by ${approver.by}.${approver.note ? ` Note: ${approver.note}` : ""}`, { versionId: doc.versionId })],
      };
      const checked = checkStorable(next);
      if (!checked.ok) return checked;
      const written = repo.replaceDraft(next, expectedRevision);
      if (!written.ok) return written;
      return { ok: true, value: next };
    },

    /**
     * New draft from an existing version: "edit" an approved version, or
     * "restore" an earlier one. The source is never touched.
     */
    createDraftFrom(versionId: string, purpose: "edit" | "restore"): Result<LayoutDocument> {
      const loaded = repo.get(versionId);
      if (!loaded.ok) return loaded;
      const source = loaded.value.doc;
      if (purpose === "edit" && source.status !== "approved") {
        return fail("INVALID_DOCUMENT", "Only an approved version is edited through a new draft; open the draft directly.");
      }
      const family = lineage(source.layoutId);
      if (!family.ok) return family;
      const open = family.value.find((s) => s.status === "draft");
      if (open) return fail("DRAFT_EXISTS", `This layout already has an open draft (v${open.versionNo}). Open it, or delete it first.`, { draftVersionId: open.versionId });
      const versionNo = Math.max(0, ...family.value.map((s) => s.versionNo)) + 1;
      const draft = draftFromVersion(source, { versionId: freshId(), versionNo, at: clock(), purpose });
      const checked = checkStorable(draft);
      if (!checked.ok) return checked;
      return repo.insert(draft);
    },

    /** Copy into a new lineage (draft v1). */
    saveAsCopy(versionId: string, name: string): Result<LayoutDocument> {
      const loaded = repo.get(versionId);
      if (!loaded.ok) return loaded;
      const copy = copyOfVersion(loaded.value.doc, { layoutId: freshId(), versionId: freshId(), at: clock(), name, kind: "copy" });
      const checked = checkStorable(copy);
      if (!checked.ok) return checked;
      return repo.insert(copy);
    },

    setArchived(versionId: string, archived: boolean): Result<null> {
      return repo.setArchived(versionId, archived);
    },

    deleteDraft(versionId: string): Result<null> {
      return repo.removeDraft(versionId);
    },

    rawRecord(versionId: string): Result<string | null> {
      return repo.getRaw(versionId);
    },

    health(): Result<StorageHealth> {
      return repo.health();
    },

    exportBackup(layoutIds?: readonly string[]): Result<BackupExport> {
      return exportBackup(repo, clock(), layoutIds);
    },

    previewImport(text: string): Result<ImportPreview> {
      return previewImport(repo, text);
    },

    commitImport(preview: ImportPreview): Result<ImportResult> {
      return commitImport(repo, preview, { clock, newId: freshId });
    },
  };
}

export type LayoutDocumentCore = ReturnType<typeof createLayoutDocumentCore>;

type Async<T> = { [K in keyof T]: T[K] extends (...args: infer A) => infer R ? (...args: A) => Promise<R> : never };

/** Promise facade (the UI uses this; the NIDLE API version will be truly async). */
export function createLayoutDocumentService(deps: ServiceDeps): Async<LayoutDocumentCore> {
  const core = createLayoutDocumentCore(deps);
  const wrapped = {} as Record<string, unknown>;
  for (const [name, fn] of Object.entries(core)) {
    wrapped[name] = (...args: unknown[]) => {
      try {
        return Promise.resolve((fn as (...a: unknown[]) => unknown)(...args));
      } catch (error) {
        return Promise.resolve(fail("STORAGE_UNAVAILABLE", error instanceof Error ? error.message : String(error)));
      }
    };
  }
  return wrapped as Async<LayoutDocumentCore>;
}

/** The app's service over this browser's localStorage. */
export function browserLayoutService(prefix?: string): Async<LayoutDocumentCore> {
  return createLayoutDocumentService({
    repo: new LocalLayoutRepository(browserStore(), prefix ? { prefix } : {}),
    clock: () => new Date().toISOString(),
    newId: randomId,
  });
}
