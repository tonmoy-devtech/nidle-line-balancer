// ─── localStorage layout repository (Phase 4b) ──────────────────────────────
// One key per version (the source of truth) + a rebuildable index cache.
// Every write is all-or-nothing (writeAtomically). Records that cannot be read
// (corrupt, invalid, newer schema) are reported and kept — never deleted or
// repaired. Approved records are never rewritten or removed.
// Spec: docs/phase-4/phase-4b-scope.md §3–§5.

import type {
  LayoutDocument,
  LayoutSummary,
  LoadedDocument,
  RepositoryError,
  RepositoryErrorCode,
  Result,
} from "../../../types/pre-production/lineBalancingUi.types.ts";
import { isQuotaError, writeAtomically, type KeyValueStore } from "./keyValueStore.ts";
import { LAYOUT_DOCUMENT_CODEC, readRecordText, type DocumentCodec, type RecordRead } from "./migrations.ts";
import type { LayoutRepository, ScanEntry, StorageHealth } from "./layoutRepository.ts";

export const DEFAULT_PREFIX = "nlb.";
export const STORE_FORMAT = 1;
const INDEX_FORMAT = 1;
const LIFECYCLE_FORMAT = 1;
/** Typical browser localStorage limit (characters); used only for the usage display. */
export const ASSUMED_QUOTA_CHARS = 5_000_000;

interface IndexEntry {
  versionId: string;
  state: ScanEntry["state"];
  rawLength: number;
  summary: Omit<LayoutSummary, "archived"> | null;
  reason: string | null;
}

export interface LocalRepositoryOptions<T = LayoutDocument> {
  prefix?: string;
  codec?: DocumentCodec<T>;
}

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
export const fail = (code: RepositoryErrorCode, message: string, extra: Partial<RepositoryError> = {}): { ok: false; error: RepositoryError } => ({
  ok: false,
  error: { code, message, details: [], ...extra },
});

function storageFailure(error: unknown, action: string): { ok: false; error: RepositoryError } {
  if (isQuotaError(error)) {
    return fail("QUOTA_EXCEEDED", `Browser storage is full, so the ${action} was not written. Nothing was changed. Export a backup and delete old drafts to free space.`);
  }
  const msg = error instanceof Error ? error.message : String(error);
  return fail("STORAGE_UNAVAILABLE", `Browser storage cannot be used (${msg}). The ${action} was not written.`);
}

export const summaryOf = (doc: LayoutDocument): Omit<LayoutSummary, "archived"> => ({
  versionId: doc.versionId,
  layoutId: doc.layoutId,
  versionNo: doc.versionNo,
  status: doc.status,
  revision: doc.revision,
  name: doc.name,
  styleId: doc.styleId,
  styleLabel: doc.styleLabel,
  lineId: doc.lineId,
  updatedAt: doc.updatedAt,
  schemaVersion: doc.schemaVersion,
});

/** Summary of a scanned record; schemaVersion is the version it is STORED in. */
const storedSummary = (e: ScanEntry): Omit<LayoutSummary, "archived"> => ({
  ...summaryOf(e.doc as LayoutDocument),
  schemaVersion: e.storedVersion ?? (e.doc as LayoutDocument).schemaVersion,
});

export class LocalLayoutRepository implements LayoutRepository {
  readonly prefix: string;
  private readonly store: KeyValueStore | null;
  private readonly codec: DocumentCodec<LayoutDocument>;

  constructor(store: KeyValueStore | null, options: LocalRepositoryOptions = {}) {
    this.store = store;
    this.prefix = options.prefix ?? DEFAULT_PREFIX;
    this.codec = options.codec ?? LAYOUT_DOCUMENT_CODEC;
  }

  // ── keys ──────────────────────────────────────────────────────────────────
  private get recordPrefix(): string { return `${this.prefix}layout.`; }
  recordKey(versionId: string): string { return `${this.recordPrefix}${versionId}`; }
  get indexKey(): string { return `${this.prefix}layouts.index`; }
  get lifecycleKey(): string { return `${this.prefix}layouts.lifecycle`; }
  get metaKey(): string { return `${this.prefix}store.meta`; }
  premigrationKey(versionId: string): string { return `${this.prefix}backup.premigration.${versionId}`; }

  private requireStore(): KeyValueStore {
    if (!this.store) throw new Error("storage is not available in this browser");
    return this.store;
  }

  private recordKeys(): string[] {
    return this.requireStore().keys().filter((k) => k.startsWith(this.recordPrefix)).sort();
  }

  // ── reading ───────────────────────────────────────────────────────────────
  private readKey(key: string): { raw: string; read: RecordRead<LayoutDocument> } | null {
    const raw = this.requireStore().getItem(key);
    if (raw === null) return null;
    const read = readRecordText(raw, this.codec);
    const keyId = key.slice(this.recordPrefix.length);
    if (read.kind === "ok" && read.doc.versionId !== keyId) {
      return {
        raw,
        read: { kind: "unreadable", reason: `versionId "${read.doc.versionId}" does not match its storage key "${keyId}".`, issues: [] },
      };
    }
    return { raw, read };
  }

  private entryOf(key: string, raw: string, read: RecordRead<LayoutDocument>): ScanEntry {
    const versionId = key.slice(this.recordPrefix.length);
    if (read.kind === "ok") {
      return { key, versionId, state: "ok", raw, doc: read.doc, migratedFrom: read.migratedFrom, reason: null, issues: [], storedVersion: read.storedVersion };
    }
    if (read.kind === "unsupported") {
      return { key, versionId, state: "unsupported", raw, doc: null, migratedFrom: null, reason: read.reason, issues: [], storedVersion: read.storedVersion };
    }
    return { key, versionId, state: "unreadable", raw, doc: null, migratedFrom: null, reason: read.reason, issues: read.issues, storedVersion: null };
  }

  /** Reads every record (the source of truth). */
  scan(): Result<ScanEntry[]> {
    try {
      const out: ScanEntry[] = [];
      for (const key of this.recordKeys()) {
        const r = this.readKey(key);
        if (r) out.push(this.entryOf(key, r.raw, r.read));
      }
      return ok(out);
    } catch (error) {
      return storageFailure(error, "read");
    }
  }

  private indexEntryOf(e: ScanEntry): IndexEntry {
    return { versionId: e.versionId, state: e.state, rawLength: e.raw.length, summary: e.doc ? storedSummary(e) : null, reason: e.reason };
  }

  /** The index if it exists, parses, and matches the stored record keys and lengths; else null + why. */
  private loadIndex(): { entries: IndexEntry[] | null; problem: string | null } {
    const store = this.requireStore();
    const raw = store.getItem(this.indexKey);
    if (raw === null) {
      // Nothing saved yet is the normal empty state, not a damaged index.
      return this.recordKeys().length === 0 ? { entries: [], problem: null } : { entries: null, problem: "The index was missing." };
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { entries: null, problem: "The index was not valid JSON." };
    }
    const p = parsed as { indexFormat?: unknown; schemaVersion?: unknown; entries?: unknown };
    if (typeof parsed !== "object" || parsed === null || p.indexFormat !== INDEX_FORMAT || !Array.isArray(p.entries)) {
      return { entries: null, problem: "The index had an unexpected shape." };
    }
    // An index built by an app with another schema version classified records with other rules.
    if (p.schemaVersion !== this.codec.currentVersion) {
      return { entries: null, problem: "The index was built by a different app version." };
    }
    const entries = p.entries as IndexEntry[];
    const wellFormed = entries.every(
      (e) => e && typeof e.versionId === "string" && typeof e.rawLength === "number" && ["ok", "unsupported", "unreadable"].includes(e.state) && (e.state !== "ok" || (e.summary !== null && typeof e.summary === "object")),
    );
    if (!wellFormed) return { entries: null, problem: "The index had an unexpected shape." };
    const keys = this.recordKeys();
    const indexed = entries.map((e) => this.recordKey(e.versionId)).sort();
    if (keys.length !== indexed.length || keys.some((k, i) => k !== indexed[i])) {
      return { entries: null, problem: "The index did not match the stored records." };
    }
    for (const e of entries) {
      const rec = store.getItem(this.recordKey(e.versionId));
      if (rec === null || rec.length !== e.rawLength) return { entries: null, problem: "The index was out of date." };
    }
    return { entries, problem: null };
  }

  private serializeIndex(entries: IndexEntry[]): string {
    const sorted = [...entries].sort((a, b) => (a.versionId < b.versionId ? -1 : a.versionId > b.versionId ? 1 : 0));
    return JSON.stringify({ indexFormat: INDEX_FORMAT, schemaVersion: this.codec.currentVersion, entries: sorted });
  }

  /** Index entries after a change, starting from a trustworthy index or a fresh scan. */
  private indexWith(change: { upsert?: IndexEntry[]; remove?: string[] }): string {
    const current = this.loadIndex().entries ?? (this.scanOrThrow().map((e) => this.indexEntryOf(e)));
    const removed = new Set([...(change.remove ?? []), ...(change.upsert ?? []).map((e) => e.versionId)]);
    return this.serializeIndex([...current.filter((e) => !removed.has(e.versionId)), ...(change.upsert ?? [])]);
  }

  private scanOrThrow(): ScanEntry[] {
    const r = this.scan();
    if (!r.ok) throw new Error(r.error.message);
    return r.value;
  }

  private archivedSet(): { set: Set<string>; problem: string | null; raw: string | null } {
    const raw = this.requireStore().getItem(this.lifecycleKey);
    if (raw === null) return { set: new Set(), problem: null, raw };
    try {
      const parsed = JSON.parse(raw) as { lifecycleFormat?: unknown; archived?: unknown };
      if (parsed?.lifecycleFormat === LIFECYCLE_FORMAT && Array.isArray(parsed.archived) && parsed.archived.every((x) => typeof x === "string")) {
        return { set: new Set(parsed.archived as string[]), problem: null, raw };
      }
      return { set: new Set(), problem: "The archive list has an unexpected shape; it is kept and ignored.", raw };
    } catch {
      return { set: new Set(), problem: "The archive list is not valid JSON; it is kept and ignored.", raw };
    }
  }

  private storeFormat(): { format: number | null; problem: string | null; raw: string | null } {
    const raw = this.requireStore().getItem(this.metaKey);
    if (raw === null) return { format: null, problem: null, raw };
    try {
      const parsed = JSON.parse(raw) as { storeFormat?: unknown };
      if (typeof parsed?.storeFormat === "number" && Number.isInteger(parsed.storeFormat)) return { format: parsed.storeFormat, problem: null, raw };
    } catch {
      /* reported below */
    }
    return { format: null, problem: "The storage format marker is damaged; it is kept as a backup and rewritten on the next save.", raw };
  }

  /** Extra writes every write operation needs: store marker (and backup of a damaged one). */
  private metaWrites(): { writes: { key: string; value: string }[]; blocked: string | null } {
    const meta = this.storeFormat();
    if (meta.format !== null && meta.format > STORE_FORMAT) {
      return { writes: [], blocked: `This browser's layout storage was written by a newer version of the app (storage format ${meta.format}). It is read-only here.` };
    }
    if (meta.format === STORE_FORMAT) return { writes: [], blocked: null };
    const writes = [{ key: this.metaKey, value: JSON.stringify({ storeFormat: STORE_FORMAT }) }];
    if (meta.problem && meta.raw !== null) writes.unshift({ key: `${this.metaKey}.damaged`, value: meta.raw });
    return { writes, blocked: null };
  }

  list(): Result<{ summaries: LayoutSummary[]; problems: ScanEntry[]; indexRepaired: string | null }> {
    try {
      const archived = this.archivedSet().set;
      const loaded = this.loadIndex();
      if (loaded.entries) {
        const summaries = loaded.entries.filter((e) => e.state === "ok" && e.summary).map((e) => ({ ...(e.summary as Omit<LayoutSummary, "archived">), archived: archived.has(e.versionId) }));
        const problemIds = loaded.entries.filter((e) => e.state !== "ok").map((e) => e.versionId);
        const problems: ScanEntry[] = [];
        for (const id of problemIds) {
          const r = this.readKey(this.recordKey(id));
          if (r) problems.push(this.entryOf(this.recordKey(id), r.raw, r.read));
        }
        return ok({ summaries: sortSummaries(summaries), problems, indexRepaired: null });
      }
      // Rebuild the cache from the records. A failed write here is harmless: the next read rebuilds again.
      const entries = this.scanOrThrow();
      const meta = this.storeFormat();
      if (!(meta.format !== null && meta.format > STORE_FORMAT)) {
        try {
          this.requireStore().setItem(this.indexKey, this.serializeIndex(entries.map((e) => this.indexEntryOf(e))));
        } catch {
          /* read path never fails because the cache could not be written */
        }
      }
      return ok({
        summaries: sortSummaries(entries.filter((e) => e.doc).map((e) => ({ ...storedSummary(e), archived: archived.has(e.versionId) }))),
        problems: entries.filter((e) => e.state !== "ok"),
        indexRepaired: loaded.problem,
      });
    } catch (error) {
      return storageFailure(error, "read");
    }
  }

  get(versionId: string): Result<LoadedDocument> {
    try {
      const r = this.readKey(this.recordKey(versionId));
      if (!r) return fail("NOT_FOUND", `Layout version ${versionId} was not found.`);
      if (r.read.kind === "unsupported") return fail("UNSUPPORTED_SCHEMA", r.read.reason);
      if (r.read.kind === "unreadable") return fail("UNREADABLE", r.read.reason, { details: r.read.issues });
      return ok({ doc: r.read.doc, migratedFrom: r.read.migratedFrom, archived: this.archivedSet().set.has(versionId) });
    } catch (error) {
      return storageFailure(error, "read");
    }
  }

  /** Raw stored text of one record (byte-level immutability checks, export). */
  getRaw(versionId: string): Result<string | null> {
    try {
      return ok(this.requireStore().getItem(this.recordKey(versionId)));
    } catch (error) {
      return storageFailure(error, "read");
    }
  }

  private encode(doc: LayoutDocument): string {
    return JSON.stringify(this.codec.encode(doc));
  }

  insert(doc: LayoutDocument): Result<LayoutDocument> {
    try {
      const meta = this.metaWrites();
      if (meta.blocked) return fail("UNSUPPORTED_SCHEMA", meta.blocked);
      const store = this.requireStore();
      const key = this.recordKey(doc.versionId);
      if (store.getItem(key) !== null) return fail("CONFLICT", `A version with id ${doc.versionId} already exists. Nothing was written.`);
      const text = this.encode(doc);
      const entry: IndexEntry = { versionId: doc.versionId, state: "ok", rawLength: text.length, summary: summaryOf(doc), reason: null };
      const failure = writeAtomically(store, [...meta.writes, { key, value: text }, { key: this.indexKey, value: this.indexWith({ upsert: [entry] }) }]);
      if (failure) return storageFailure(failure.error, "layout");
      return ok(doc);
    } catch (error) {
      return storageFailure(error, "layout");
    }
  }

  /**
   * Compare-and-set replacement of a DRAFT. Refused when the stored version is
   * approved (IMMUTABLE), unreadable, or at another revision (CONFLICT).
   */
  replaceDraft(next: LayoutDocument, expectedRevision: number): Result<LayoutDocument> {
    try {
      const meta = this.metaWrites();
      if (meta.blocked) return fail("UNSUPPORTED_SCHEMA", meta.blocked);
      const store = this.requireStore();
      const key = this.recordKey(next.versionId);
      const current = this.readKey(key);
      if (!current) return fail("NOT_FOUND", `Layout version ${next.versionId} was not found.`);
      if (current.read.kind === "unsupported") return fail("UNSUPPORTED_SCHEMA", current.read.reason);
      if (current.read.kind === "unreadable") return fail("UNREADABLE", `The stored version cannot be read, so it is not overwritten. ${current.read.reason}`, { details: current.read.issues });
      const stored = current.read.doc;
      if (stored.status !== "draft") return fail("IMMUTABLE", `Version ${stored.versionNo} is approved and cannot be changed. Create a new draft from it instead.`);
      if (stored.revision !== expectedRevision) {
        return fail("CONFLICT", `This draft was saved elsewhere (another tab?) at revision ${stored.revision}; you were editing revision ${expectedRevision}. Nothing was overwritten.`, { stored });
      }
      const text = this.encode(next);
      const writes: { key: string; value: string }[] = [...meta.writes];
      // Keep the original text of a record stored in an older schema before it is rewritten.
      if (current.read.migratedFrom !== null && store.getItem(this.premigrationKey(next.versionId)) === null) {
        writes.push({ key: this.premigrationKey(next.versionId), value: current.raw });
      }
      const entry: IndexEntry = { versionId: next.versionId, state: "ok", rawLength: text.length, summary: summaryOf(next), reason: null };
      writes.push({ key, value: text }, { key: this.indexKey, value: this.indexWith({ upsert: [entry] }) });
      const failure = writeAtomically(store, writes);
      if (failure) return storageFailure(failure.error, "layout");
      return ok(next);
    } catch (error) {
      return storageFailure(error, "layout");
    }
  }

  removeDraft(versionId: string): Result<null> {
    try {
      const meta = this.metaWrites();
      if (meta.blocked) return fail("UNSUPPORTED_SCHEMA", meta.blocked);
      const key = this.recordKey(versionId);
      const current = this.readKey(key);
      if (!current) return fail("NOT_FOUND", `Layout version ${versionId} was not found.`);
      if (current.read.kind !== "ok") return fail("UNREADABLE", "Records that cannot be read are kept, never deleted by the app.");
      if (current.read.doc.status !== "draft") return fail("IMMUTABLE", "Approved versions cannot be deleted.");
      const failure = writeAtomically(this.requireStore(), [...meta.writes, { key, value: null }, { key: this.indexKey, value: this.indexWith({ remove: [versionId] }) }]);
      if (failure) return storageFailure(failure.error, "deletion");
      return ok(null);
    } catch (error) {
      return storageFailure(error, "deletion");
    }
  }

  setArchived(versionId: string, archived: boolean): Result<null> {
    try {
      const meta = this.metaWrites();
      if (meta.blocked) return fail("UNSUPPORTED_SCHEMA", meta.blocked);
      const store = this.requireStore();
      if (store.getItem(this.recordKey(versionId)) === null) return fail("NOT_FOUND", `Layout version ${versionId} was not found.`);
      const current = this.archivedSet();
      const set = new Set(current.set);
      if (archived) set.add(versionId);
      else set.delete(versionId);
      const writes: { key: string; value: string }[] = [...meta.writes];
      // A damaged archive list is kept as a backup, never silently discarded.
      if (current.problem && current.raw !== null) writes.push({ key: `${this.lifecycleKey}.damaged`, value: current.raw });
      writes.push({ key: this.lifecycleKey, value: JSON.stringify({ lifecycleFormat: LIFECYCLE_FORMAT, archived: [...set].sort() }) });
      const failure = writeAtomically(store, writes);
      if (failure) return storageFailure(failure.error, "archive marker");
      return ok(null);
    } catch (error) {
      return storageFailure(error, "archive marker");
    }
  }

  archivedIds(): Result<string[]> {
    try {
      return ok([...this.archivedSet().set].sort());
    } catch (error) {
      return storageFailure(error, "read");
    }
  }

  /** Adds new records as raw text, all or nothing (backup import). Never overwrites. */
  insertRawBatch(records: readonly { versionId: string; text: string; doc: LayoutDocument; storedVersion: number }[], archived: readonly string[]): Result<null> {
    try {
      const meta = this.metaWrites();
      if (meta.blocked) return fail("UNSUPPORTED_SCHEMA", meta.blocked);
      const store = this.requireStore();
      for (const r of records) {
        if (store.getItem(this.recordKey(r.versionId)) !== null) return fail("CONFLICT", `A version with id ${r.versionId} already exists.`);
      }
      const writes: { key: string; value: string }[] = [...meta.writes, ...records.map((r) => ({ key: this.recordKey(r.versionId), value: r.text }))];
      const entries: IndexEntry[] = records.map((r) => ({ versionId: r.versionId, state: "ok", rawLength: r.text.length, summary: summaryOf(r.doc), reason: null }));
      writes.push({ key: this.indexKey, value: this.indexWith({ upsert: entries }) });
      if (archived.length > 0) {
        const current = this.archivedSet();
        if (current.problem && current.raw !== null) writes.push({ key: `${this.lifecycleKey}.damaged`, value: current.raw });
        const set = new Set([...current.set, ...archived]);
        writes.push({ key: this.lifecycleKey, value: JSON.stringify({ lifecycleFormat: LIFECYCLE_FORMAT, archived: [...set].sort() }) });
      }
      const failure = writeAtomically(store, writes);
      if (failure) return storageFailure(failure.error, "import");
      return ok(null);
    } catch (error) {
      return storageFailure(error, "import");
    }
  }

  health(): Result<StorageHealth> {
    if (!this.store) {
      return ok(emptyHealth("Browser storage is not available (site data blocked, or a private mode that disables it). Layouts cannot be saved."));
    }
    try {
      const store = this.store;
      // Listing repairs a stale index; health reports what was found and fixed.
      const listed = this.list();
      const indexProblem = listed.ok ? listed.value.indexRepaired : this.loadIndex().problem;
      const entries = this.scanOrThrow();
      const lifecycle = this.archivedSet();
      const meta = this.storeFormat();
      const keys = store.keys();
      const ownKeys = keys.filter((k) => k.startsWith(this.prefix));
      const size = (list: string[]) => list.reduce((s, k) => s + k.length + (store.getItem(k)?.length ?? 0), 0);
      const readOnly = meta.format !== null && meta.format > STORE_FORMAT;
      return ok({
        available: true,
        unavailableReason: null,
        readOnly,
        readOnlyReason: readOnly ? `Storage format ${meta.format} is newer than this app supports (${STORE_FORMAT}).` : null,
        usedChars: size(ownKeys),
        totalUsedChars: size(keys),
        assumedQuotaChars: ASSUMED_QUOTA_CHARS,
        recordCount: entries.length,
        readableCount: entries.filter((e) => e.state === "ok").length,
        migratedCount: entries.filter((e) => e.migratedFrom !== null).length,
        approvedCount: entries.filter((e) => e.doc?.status === "approved").length,
        draftCount: entries.filter((e) => e.doc?.status === "draft").length,
        unreadable: entries.filter((e) => e.state === "unreadable"),
        unsupported: entries.filter((e) => e.state === "unsupported"),
        indexProblem,
        lifecycleProblem: lifecycle.problem,
        storeFormatProblem: meta.problem,
        premigrationBackups: ownKeys.filter((k) => k.startsWith(`${this.prefix}backup.premigration.`)).length,
        damagedBackups: ownKeys.filter((k) => k.endsWith(".damaged")).length,
      });
    } catch (error) {
      const r = storageFailure(error, "read");
      return ok(emptyHealth(r.error.message));
    }
  }
}

function emptyHealth(reason: string): StorageHealth {
  return {
    available: false,
    unavailableReason: reason,
    readOnly: true,
    readOnlyReason: reason,
    usedChars: 0,
    totalUsedChars: 0,
    assumedQuotaChars: ASSUMED_QUOTA_CHARS,
    recordCount: 0,
    readableCount: 0,
    migratedCount: 0,
    approvedCount: 0,
    draftCount: 0,
    unreadable: [],
    unsupported: [],
    indexProblem: null,
    lifecycleProblem: null,
    storeFormatProblem: null,
    premigrationBackups: 0,
    damagedBackups: 0,
  };
}

function sortSummaries(list: LayoutSummary[]): LayoutSummary[] {
  return [...list].sort((a, b) => (a.layoutId < b.layoutId ? -1 : a.layoutId > b.layoutId ? 1 : a.versionNo - b.versionNo));
}
