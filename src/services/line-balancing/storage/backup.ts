// ─── Backup export / import (Phase 4b) ──────────────────────────────────────
// Export: every stored record exactly as stored (its own schema version), the
// archive markers, the raw text of unreadable records, and a SHA-256 checksum.
// Import: verify → validate/migrate → preview → all-or-nothing commit. Import
// only ADDS keys: it never overwrites a record and never touches an approved one.
// Spec: docs/phase-4/phase-4b-scope.md §6.

import type { LayoutDocument, Result } from "../../../types/pre-production/lineBalancingUi.types.ts";
import { canonicalJson } from "./canonicalJson.ts";
import { sha256 } from "./sha256.ts";
import { fail } from "./localLayoutRepository.ts";
import { LAYOUT_DOCUMENT_CODEC, readParsedRecord, type RawRecord } from "./migrations.ts";
import { copyOfVersion } from "../../../utils/line-balancing/layoutDocumentFactory.ts";
import type { LayoutRepository } from "./layoutRepository.ts";

export const BACKUP_FORMAT = "nidle-line-balancer.backup";
export const BACKUP_FORMAT_VERSION = 1;

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  exportedAt: string;
  dataSource: "simulated";
  records: RawRecord[];
  lifecycle: { archived: string[] };
  unreadable: { key: string; raw: string; reason: string }[];
  checksum: { algorithm: "SHA-256"; value: string };
}

export interface BackupExport {
  file: BackupFile;
  /** Text to save (pretty-printed; the checksum is over canonical JSON, so formatting does not matter). */
  text: string;
  fileName: string;
  recordCount: number;
  unreadableCount: number;
}

export function backupChecksum(file: Omit<BackupFile, "checksum"> | BackupFile): string {
  const { checksum: _c, ...body } = file as BackupFile;
  return sha256(canonicalJson(body));
}

/** Exports everything, or only the given lineages (unreadable records only with everything). */
export function exportBackup(repo: LayoutRepository, exportedAt: string, layoutIds?: readonly string[]): Result<BackupExport> {
  const scanned = repo.scan();
  if (!scanned.ok) return scanned;
  const archived = repo.archivedIds();
  if (!archived.ok) return archived;
  const wanted = layoutIds ? new Set(layoutIds) : null;

  const records: RawRecord[] = [];
  const unreadable: BackupFile["unreadable"] = [];
  const exportedIds = new Set<string>();
  for (const entry of scanned.value) {
    if (entry.state === "unreadable") {
      if (!wanted) unreadable.push({ key: entry.key, raw: entry.raw, reason: entry.reason ?? "" });
      continue;
    }
    const parsed = JSON.parse(entry.raw) as RawRecord;
    const layoutId = entry.doc?.layoutId ?? (typeof parsed.layoutId === "string" ? parsed.layoutId : null);
    if (wanted && (layoutId === null || !wanted.has(layoutId))) continue;
    records.push(parsed);
    exportedIds.add(entry.versionId);
  }
  const body: Omit<BackupFile, "checksum"> = {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    exportedAt,
    dataSource: "simulated",
    records,
    lifecycle: { archived: archived.value.filter((id) => exportedIds.has(id)) },
    unreadable,
  };
  const file: BackupFile = { ...body, checksum: { algorithm: "SHA-256", value: backupChecksum(body) } };
  const stamp = exportedAt.replace(/[:.]/g, "-");
  return {
    ok: true,
    value: { file, text: JSON.stringify(file, null, 2), fileName: `nidle-layouts-backup-${stamp}.json`, recordCount: records.length, unreadableCount: unreadable.length },
  };
}

export type ImportAction = "new" | "identical" | "copy" | "invalid" | "unsupported";

export interface ImportItem {
  index: number;
  versionId: string | null;
  name: string | null;
  versionNo: number | null;
  status: string | null;
  action: ImportAction;
  reason: string;
}

export interface ImportPreview {
  exportedAt: string;
  items: ImportItem[];
  /** Unreadable entries carried in the file (never imported). */
  fileUnreadable: number;
  counts: Record<ImportAction, number>;
  /** What commit will write. */
  plan: { record: RawRecord; doc: LayoutDocument; storedVersion: number; action: "new" | "copy" }[];
  archived: string[];
}

export interface ImportResult {
  added: number;
  copied: number;
  skipped: number;
  rejected: number;
  newVersionIds: string[];
}

const reject = (message: string, details: string[] = []) => fail("IMPORT_REJECTED", message, { details });

export function previewImport(repo: LayoutRepository, text: string): Result<ImportPreview> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return reject(`The file is not valid JSON (damaged or truncated?): ${error instanceof Error ? error.message : String(error)}`);
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return reject("The file is not a layout backup.");
  const file = parsed as Partial<BackupFile>;
  if (file.format !== BACKUP_FORMAT) return reject("The file is not a NIDLE line-balancer backup.");
  if (file.formatVersion !== BACKUP_FORMAT_VERSION) {
    return reject(`Backup format version ${String(file.formatVersion)} is not supported (this app reads version ${BACKUP_FORMAT_VERSION}).`);
  }
  if (!Array.isArray(file.records) || !Array.isArray(file.unreadable) || typeof file.exportedAt !== "string" ||
      !file.lifecycle || !Array.isArray(file.lifecycle.archived) || !file.checksum || typeof file.checksum.value !== "string") {
    return reject("The backup is missing required parts (records, lifecycle, unreadable, checksum).");
  }
  if (file.checksum.algorithm !== "SHA-256") return reject(`Checksum algorithm ${String(file.checksum.algorithm)} is not supported.`);
  if (backupChecksum(file as BackupFile) !== file.checksum.value) {
    return reject("The checksum does not match: the file was changed or damaged after export. Nothing was imported.");
  }

  const ids = file.records.map((r) => (typeof r === "object" && r !== null && typeof (r as RawRecord).versionId === "string" ? ((r as RawRecord).versionId as string) : null));
  const dup = ids.filter((id, i) => id !== null && ids.indexOf(id) !== i) as string[];
  if (dup.length > 0) return reject("The backup lists the same version id more than once.", [...new Set(dup)]);

  const listed = repo.list();
  if (!listed.ok) return listed;
  const draftLineages = new Set(listed.value.summaries.filter((s) => s.status === "draft").map((s) => s.layoutId));
  const versionNos = new Set(listed.value.summaries.map((s) => `${s.layoutId}#${s.versionNo}`));

  const items: ImportItem[] = [];
  const plan: ImportPreview["plan"] = [];
  for (const [index, record] of file.records.entries()) {
    const read = readParsedRecord(record, LAYOUT_DOCUMENT_CODEC);
    const raw = (typeof record === "object" && record !== null ? record : {}) as RawRecord;
    const base = {
      index,
      versionId: typeof raw.versionId === "string" ? raw.versionId : null,
      name: typeof raw.name === "string" ? raw.name : null,
      versionNo: typeof raw.versionNo === "number" ? raw.versionNo : null,
      status: typeof raw.status === "string" ? raw.status : null,
    };
    if (read.kind === "unsupported") {
      items.push({ ...base, action: "unsupported", reason: read.reason });
      continue;
    }
    if (read.kind === "unreadable") {
      items.push({ ...base, action: "invalid", reason: [read.reason, ...read.issues.slice(0, 5)].join(" ") });
      continue;
    }
    const doc = read.doc;
    const existing = repo.getRaw(doc.versionId);
    if (!existing.ok) return existing;
    if (existing.value !== null) {
      let same = existing.value === JSON.stringify(record);
      if (!same) {
        try {
          same = canonicalJson(JSON.parse(existing.value)) === canonicalJson(record);
        } catch {
          same = false;
        }
      }
      if (same) {
        items.push({ ...base, action: "identical", reason: "Already in this browser, unchanged. Skipped." });
      } else {
        items.push({ ...base, action: "copy", reason: "A version with this id exists with different content. Imported as a copy; the existing one is not touched." });
        plan.push({ record: raw, doc, storedVersion: read.storedVersion, action: "copy" });
      }
      continue;
    }
    if (doc.status === "draft" && draftLineages.has(doc.layoutId)) {
      items.push({ ...base, action: "copy", reason: "This layout already has an open draft here. Imported as a copy in a new layout." });
      plan.push({ record: raw, doc, storedVersion: read.storedVersion, action: "copy" });
      continue;
    }
    if (versionNos.has(`${doc.layoutId}#${doc.versionNo}`)) {
      items.push({ ...base, action: "copy", reason: `This layout already has a different v${doc.versionNo} here. Imported as a copy in a new layout.` });
      plan.push({ record: raw, doc, storedVersion: read.storedVersion, action: "copy" });
      continue;
    }
    if (doc.status === "draft") draftLineages.add(doc.layoutId);
    versionNos.add(`${doc.layoutId}#${doc.versionNo}`);
    items.push({ ...base, action: "new", reason: read.migratedFrom === null ? "New." : `New (stored in schema v${read.migratedFrom}; read through the migration chain).` });
    plan.push({ record: raw, doc, storedVersion: read.storedVersion, action: "new" });
  }

  const counts: Record<ImportAction, number> = { new: 0, identical: 0, copy: 0, invalid: 0, unsupported: 0 };
  for (const item of items) counts[item.action]++;
  const newIds = new Set(plan.filter((p) => p.action === "new").map((p) => p.doc.versionId));
  return {
    ok: true,
    value: {
      exportedAt: file.exportedAt,
      items,
      fileUnreadable: file.unreadable.length,
      counts,
      plan,
      archived: file.lifecycle.archived.filter((id): id is string => typeof id === "string" && newIds.has(id)),
    },
  };
}

export function commitImport(
  repo: LayoutRepository,
  preview: ImportPreview,
  deps: { clock: () => string; newId: () => string },
): Result<ImportResult> {
  const at = deps.clock();
  const writes: { versionId: string; text: string; doc: LayoutDocument; storedVersion: number }[] = [];
  let copied = 0;
  for (const p of preview.plan) {
    if (p.action === "new") {
      // Added exactly as exported: an approved record keeps its original bytes and schema.
      writes.push({ versionId: p.doc.versionId, text: JSON.stringify(p.record), doc: p.doc, storedVersion: p.storedVersion });
    } else {
      const copy = copyOfVersion(p.doc, { layoutId: deps.newId(), versionId: deps.newId(), at, name: p.doc.name, kind: "import" });
      writes.push({ versionId: copy.versionId, text: JSON.stringify(LAYOUT_DOCUMENT_CODEC.encode(copy)), doc: copy, storedVersion: copy.schemaVersion });
      copied++;
    }
  }
  if (writes.length > 0) {
    const written = repo.insertRawBatch(writes, preview.archived);
    if (!written.ok) return written;
  }
  return {
    ok: true,
    value: {
      added: writes.length - copied,
      copied,
      skipped: preview.counts.identical,
      rejected: preview.counts.invalid + preview.counts.unsupported,
      newVersionIds: writes.map((w) => w.versionId),
    },
  };
}
