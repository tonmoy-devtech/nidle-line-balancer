// Phase 4b — schema versions and migrations (C1–C7), with synthetic registries.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readParsedRecord, readRecordText, type DocumentCodec, type RawRecord } from "../../storage/migrations.ts";
import { validateLayoutDocument } from "../../../../schemas/line-balancing/layoutDocument.schema.ts";
import { allFeaturesDoc, feasibleDoc, setup } from "../../../../utils/line-balancing/tests/phase4b/phase4bFixtures.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

// ── C1–C5: a synthetic three-version chain ──────────────────────────────────
interface V3 { schemaVersion: 3; id: string; quantity: number; unit: "pcs" }
const chain: DocumentCodec<V3> = {
  currentVersion: 3,
  migrations: [
    { from: 1, to: 2, migrate: (r) => { const { qty, ...rest } = r; return { ...rest, schemaVersion: 2, quantity: qty }; } },
    {
      from: 2, to: 3, migrate: (r) => {
        if (typeof r.quantity !== "number" || r.quantity < 0) throw new Error(`quantity ${String(r.quantity)} cannot be carried over`);
        return { ...r, schemaVersion: 3, unit: "pcs" };
      },
    },
  ],
  decode: (r) => {
    const keys = Object.keys(r).sort().join(",");
    return keys === "id,quantity,schemaVersion,unit" && typeof r.id === "string" && typeof r.quantity === "number"
      ? { ok: true, doc: r as unknown as V3 }
      : { ok: false, issues: [`unexpected keys ${keys}`] };
  },
  encode: (d) => d as unknown as RawRecord,
};

describe("Phase 4b — C migration mechanics (synthetic v1→v2→v3)", () => {
  it("C1: a v1 record loads as v3 through every step, flagged as migrated; the input is untouched", () => {
    const v1 = { schemaVersion: 1, id: "a", qty: 5 };
    const frozen = structuredClone(v1);
    const r = readParsedRecord(v1, chain);
    assert.equal(r.kind, "ok");
    if (r.kind === "ok") {
      assert.deepStrictEqual(r.doc, { schemaVersion: 3, id: "a", quantity: 5, unit: "pcs" });
      assert.equal(r.migratedFrom, 1);
      assert.equal(r.storedVersion, 1);
    }
    assert.deepStrictEqual(v1, frozen);
    const v2 = readParsedRecord({ schemaVersion: 2, id: "b", quantity: 1 }, chain);
    assert.equal(v2.kind === "ok" && v2.migratedFrom, 2);
    const v3 = readParsedRecord({ schemaVersion: 3, id: "c", quantity: 1, unit: "pcs" }, chain);
    assert.equal(v3.kind === "ok" && v3.migratedFrom, null);
  });

  it("C2: a failing step makes the record unreadable, naming the step", () => {
    const r = readParsedRecord({ schemaVersion: 1, id: "a", qty: -1 }, chain);
    assert.equal(r.kind, "unreadable");
    if (r.kind === "unreadable") assert.match(r.reason, /v2→v3 failed: quantity -1 cannot be carried over/);
  });

  it("C3: a migration whose output is invalid is unreadable, not loaded", () => {
    const r = readParsedRecord({ schemaVersion: 1, id: "a", qty: 2, extra: true }, chain);
    assert.equal(r.kind, "unreadable");
    if (r.kind === "unreadable") assert.match(r.reason, /after migration from v1/);
  });

  it("a missing step, or a step that returns the wrong version, is unreadable", () => {
    const gap: DocumentCodec<V3> = { ...chain, migrations: [chain.migrations[1]!] };
    const r = readParsedRecord({ schemaVersion: 1, id: "a", qty: 2 }, gap);
    assert.equal(r.kind === "unreadable" && /No migration from schema v1/.test(r.reason), true);
    const wrong: DocumentCodec<V3> = { ...chain, migrations: [{ from: 1, to: 2, migrate: (x) => ({ ...x }) }, chain.migrations[1]!] };
    const w = readParsedRecord({ schemaVersion: 1, id: "a", qty: 2 }, wrong);
    assert.equal(w.kind === "unreadable" && /did not produce a v2 record/.test(w.reason), true);
  });

  it("C4: a newer schema is unsupported (never migrated)", () => {
    const r = readParsedRecord({ schemaVersion: 4, id: "a" }, chain);
    assert.equal(r.kind, "unsupported");
    if (r.kind === "unsupported") assert.equal(r.storedVersion, 4);
  });

  it("C5: missing, zero, negative, fractional or text schemaVersion is unreadable", () => {
    for (const v of [undefined, 0, -1, 1.5, "1", null]) {
      const rec = v === undefined ? { id: "a" } : { schemaVersion: v, id: "a" };
      assert.equal(readParsedRecord(rec, chain).kind, "unreadable", String(v));
    }
    assert.equal(readParsedRecord([1, 2], chain).kind, "unreadable");
    assert.equal(readRecordText("not json", chain).kind, "unreadable");
  });
});

// ── C4/C6/C7 at repository level: the app moves to a (synthetic) schema v2 ──
// v2 renames `name` → `title`. Stored v1 records are real documents.
const toV2 = (doc: LayoutDocument): RawRecord => {
  const { name, ...rest } = doc as unknown as RawRecord & { name: string };
  return { ...rest, schemaVersion: 2, title: name };
};
const fromV2 = (r: RawRecord): RawRecord => {
  const { title, ...rest } = r;
  return { ...rest, schemaVersion: 1, name: title };
};
const appV2: DocumentCodec<LayoutDocument> = {
  currentVersion: 2,
  migrations: [{ from: 1, to: 2, migrate: (r) => { const { name, ...rest } = r; return { ...rest, schemaVersion: 2, title: name }; } }],
  decode: (r) => {
    if (typeof r.title !== "string") return { ok: false, issues: ["title: required"] };
    const v = validateLayoutDocument(fromV2(r));
    return v.ok ? { ok: true, doc: v.doc } : { ok: false, issues: v.issues };
  },
  encode: toV2,
};

describe("Phase 4b — C migrations through the repository", () => {
  const storedV1 = () => {
    const v1 = setup();
    const draft = allFeaturesDoc({ layoutId: "lay-d", versionId: "ver-d" });
    const approvedSrc = feasibleDoc();
    v1.core.create(draft);
    v1.core.create(approvedSrc);
    const approved = v1.core.approve(approvedSrc.versionId, 1, { by: "IE", note: "" });
    assert.equal(approved.ok, true);
    const v2 = setup(v1.store.snapshot(), {}, { codec: appV2 });
    return { v2, draft, approvedId: approvedSrc.versionId, rawBefore: v1.store.snapshot() };
  };

  it("C1 (repository): v1 records load in a v2 app, flagged as migrated, with identical content", () => {
    const { v2, draft } = storedV1();
    const got = v2.repo.get("ver-d");
    assert.equal(got.ok, true);
    if (got.ok) {
      assert.equal(got.value.migratedFrom, 1);
      assert.deepStrictEqual(got.value.doc, draft);
    }
    assert.equal((v2.repo.health().ok && v2.repo.health()) ? true : false, true);
  });

  it("C6: an approved v1 record read by the v2 app is never rewritten", () => {
    const { v2, approvedId, rawBefore } = storedV1();
    const key = `nlb.layout.${approvedId}`;
    for (let i = 0; i < 3; i++) v2.repo.get(approvedId);
    v2.repo.list();
    v2.repo.health();
    v2.core.createDraftFrom(approvedId, "edit");
    v2.core.exportBackup();
    assert.equal(v2.store.getItem(key), rawBefore[key]);
    assert.equal(JSON.parse(v2.store.getItem(key) as string).schemaVersion, 1);
  });

  it("C7: saving a migrated draft first keeps the original text in a pre-migration backup", () => {
    const { v2, draft, rawBefore } = storedV1();
    const saved = v2.core.saveDraft({ ...draft, name: "Renamed in v2" }, 1);
    assert.equal(saved.ok, true);
    assert.equal(v2.store.getItem("nlb.backup.premigration.ver-d"), rawBefore["nlb.layout.ver-d"]);
    const stored = JSON.parse(v2.store.getItem("nlb.layout.ver-d") as string);
    assert.equal(stored.schemaVersion, 2);
    assert.equal(stored.title, "Renamed in v2");
    assert.equal(v2.repo.get("ver-d").ok && v2.repo.get("ver-d").ok, true);
    // A second save does not replace the original backup.
    const again = v2.core.saveDraft({ ...draft, name: "Again", revision: 2 }, 2);
    assert.equal(again.ok, true);
    assert.equal(v2.store.getItem("nlb.backup.premigration.ver-d"), rawBefore["nlb.layout.ver-d"]);
    assert.equal(v2.repo.health().ok && (v2.repo.health() as { ok: true; value: { premigrationBackups: number } }).value.premigrationBackups, 1);
  });

  it("C4 (repository): a v1 app reading v2 records lists them unsupported, read-only, kept and exported", () => {
    const { v2 } = storedV1();
    // The v2 app writes a v2 record…
    v2.core.saveDraft({ ...(v2.repo.get("ver-d") as { ok: true; value: { doc: LayoutDocument } }).value.doc, name: "v2 era" }, 1);
    // …then an old v1 app opens the same storage.
    const old = setup(v2.store.snapshot());
    const raw = old.store.getItem("nlb.layout.ver-d");
    const listed = old.core.list();
    assert.equal(listed.ok, true);
    if (listed.ok) assert.equal(listed.value.problems.find((p) => p.versionId === "ver-d")?.state, "unsupported");
    const got = old.core.get("ver-d");
    assert.equal(!got.ok && got.error.code, "UNSUPPORTED_SCHEMA");
    assert.equal(old.core.deleteDraft("ver-d").ok, false);
    const exported = old.core.exportBackup();
    assert.equal(exported.ok, true);
    if (exported.ok) assert.ok(exported.value.file.records.some((r) => r.versionId === "ver-d" && r.schemaVersion === 2));
    assert.equal(old.store.getItem("nlb.layout.ver-d"), raw);
  });
});
