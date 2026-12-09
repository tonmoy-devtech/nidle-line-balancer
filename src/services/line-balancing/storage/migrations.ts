// ─── Schema versions and migrations (Phase 4b) ──────────────────────────────
// Every stored record carries `schemaVersion`. Reading a record:
//   parse JSON → check version → run the explicit migration chain → validate.
// A migration never guesses: if a value cannot be carried over unambiguously it
// throws, and the record becomes "unreadable" with its raw text kept.
// Migration happens in memory; the stored record is never rewritten on read.
// Spec: docs/phase-4/phase-4b-scope.md §5.

import { CURRENT_SCHEMA_VERSION, type LayoutDocument } from "../../../types/pre-production/lineBalancingUi.types.ts";
import { validateLayoutDocument } from "../../../schemas/line-balancing/layoutDocument.schema.ts";

export type RawRecord = Record<string, unknown>;

export interface Migration {
  from: number;
  to: number;
  /** Pure. Must return a record with schemaVersion = to, or throw with a reason. */
  migrate(record: RawRecord): RawRecord;
}

/**
 * How documents of type T are stored. The app uses `LAYOUT_DOCUMENT_CODEC`;
 * tests inject synthetic codecs (v1→v2→v3) to exercise the mechanics.
 */
export interface DocumentCodec<T> {
  currentVersion: number;
  migrations: readonly Migration[];
  /** Validates a record that is at `currentVersion`. Never defaults or strips. */
  decode(record: RawRecord): { ok: true; doc: T } | { ok: false; issues: string[] };
  /** The record to store for a document (at `currentVersion`). */
  encode(doc: T): RawRecord;
}

/**
 * v1 → v2 (Phase 4d-5): v2 only ADDS an optional workstation field and a
 * change-log kind, so every v1 document is already a v2 document apart from
 * its version number. Nothing else is touched; the result is validated
 * against v2 like any record. Approved v1 records stay v1 in storage (they
 * are never rewritten); drafts are written as v2 on their next save, after the
 * original text is kept as a pre-migration backup.
 */
export const MIGRATION_V1_TO_V2: Migration = {
  from: 1,
  to: 2,
  migrate: (record) => ({ ...record, schemaVersion: 2 }),
};

/**
 * v2 → v3 (engine 1.1.0): v3 only ADDS a change-log kind ("obSmvChanged") and
 * an optional rule (`allowMissingSkill`), so every v2 document is already a v3
 * document apart from its version number. Same handling as v1 → v2.
 */
export const MIGRATION_V2_TO_V3: Migration = {
  from: 2,
  to: 3,
  migrate: (record) => ({ ...record, schemaVersion: 3 }),
};

export const LAYOUT_DOCUMENT_MIGRATIONS: readonly Migration[] = [MIGRATION_V1_TO_V2, MIGRATION_V2_TO_V3];

export const LAYOUT_DOCUMENT_CODEC: DocumentCodec<LayoutDocument> = {
  currentVersion: CURRENT_SCHEMA_VERSION,
  migrations: LAYOUT_DOCUMENT_MIGRATIONS,
  decode: (record) => validateLayoutDocument(record),
  encode: (doc) => doc as unknown as RawRecord,
};

export type RecordRead<T> =
  | { kind: "ok"; doc: T; record: RawRecord; storedVersion: number; migratedFrom: number | null }
  | { kind: "unsupported"; storedVersion: number; reason: string }
  | { kind: "unreadable"; reason: string; issues: string[] };

const isPlainObject = (v: unknown): v is RawRecord => typeof v === "object" && v !== null && !Array.isArray(v);

/** Reads a parsed JSON value (from storage or a backup file). Never throws. */
export function readParsedRecord<T>(value: unknown, codec: DocumentCodec<T>): RecordRead<T> {
  if (!isPlainObject(value)) return { kind: "unreadable", reason: "The record is not a JSON object.", issues: [] };
  const version = value.schemaVersion;
  if (typeof version !== "number" || !Number.isInteger(version) || version < 1) {
    return {
      kind: "unreadable",
      reason: "schemaVersion is missing or is not a positive whole number.",
      issues: [`schemaVersion: ${JSON.stringify(version) ?? "missing"}`],
    };
  }
  if (version > codec.currentVersion) {
    return {
      kind: "unsupported",
      storedVersion: version,
      reason: `Created by a newer version of the app (schema v${version}; this app reads up to v${codec.currentVersion}). Kept unchanged.`,
    };
  }

  let record: RawRecord = value;
  for (let v = version; v < codec.currentVersion; v++) {
    const step = codec.migrations.find((m) => m.from === v);
    if (!step || step.to !== v + 1) {
      return { kind: "unreadable", reason: `No migration from schema v${v} to v${v + 1}.`, issues: [] };
    }
    try {
      // Each step works on its own deep copy, so a step can never touch the original.
      const out = step.migrate(structuredClone(record));
      if (!isPlainObject(out) || out.schemaVersion !== step.to) {
        return { kind: "unreadable", reason: `Migration v${step.from}→v${step.to} did not produce a v${step.to} record.`, issues: [] };
      }
      record = out;
    } catch (error) {
      return {
        kind: "unreadable",
        reason: `Migration v${step.from}→v${step.to} failed: ${error instanceof Error ? error.message : String(error)}`,
        issues: [],
      };
    }
  }

  const decoded = codec.decode(record);
  if (!decoded.ok) {
    const where = version === codec.currentVersion ? "" : ` after migration from v${version}`;
    return { kind: "unreadable", reason: `The record does not match schema v${codec.currentVersion}${where}.`, issues: decoded.issues };
  }
  return {
    kind: "ok",
    doc: decoded.doc,
    record,
    storedVersion: version,
    migratedFrom: version === codec.currentVersion ? null : version,
  };
}

/** Reads a stored text. Never throws. `1e999` parses to Infinity and then fails validation. */
export function readRecordText<T>(text: string, codec: DocumentCodec<T>): RecordRead<T> {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (error) {
    return { kind: "unreadable", reason: `Not valid JSON: ${error instanceof Error ? error.message : String(error)}`, issues: [] };
  }
  return readParsedRecord(value, codec);
}
