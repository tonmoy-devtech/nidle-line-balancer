// Phase 4d-5 — schema v2 and the first real migration (v1 → v2), plan §3, G1/G2/G9.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LAYOUT_DOCUMENT_CODEC, readRecordText, type DocumentCodec, type RawRecord } from "../../../../services/line-balancing/storage/migrations.ts";
import { validateLayoutDocument } from "../../../../schemas/line-balancing/layoutDocument.schema.ts";
import { checkStorable } from "../../../../services/line-balancing/layoutDocument.service.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { evaluationFingerprint } from "../../../../services/line-balancing/storage/storageSelfTest.ts";
import { allDocs, allFeaturesDoc, feasibleDoc, setup } from "../phase4b/phase4bFixtures.ts";
import { CURRENT_SCHEMA_VERSION, type LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

const asV1 = (doc: LayoutDocument): RawRecord => ({ ...structuredClone(doc), schemaVersion: 1 }) as unknown as RawRecord;
const v1Text = (doc: LayoutDocument) => JSON.stringify(asV1(doc));

/** Storage holding a v1 draft and a v1 APPROVED version (written by "the v1 app"). */
function storedV1() {
  const draft = allFeaturesDoc({ layoutId: "v1-layout", versionId: "v1-draft" });
  // An approved record as the v1 app stored it: approve with this app, then rewrite the version number to 1.
  const src = feasibleDoc();
  const approver = setup();
  assert.equal(approver.core.create(src).ok, true);
  const approved = approver.core.approve(src.versionId, 1, { by: "IE", note: "v1 era" });
  assert.ok(approved.ok);
  const approvedText = v1Text(approved.value);
  const raw = {
    "nlb.layout.v1-draft": v1Text(draft),
    [`nlb.layout.${src.versionId}`]: approvedText,
  };
  return { env: setup(raw), draft, approvedId: src.versionId, approvedText, raw };
}

describe("Phase 4d-5 — schema v2 (G1)", () => {
  it("the app is at schema v3 (v2 + engine 1.1.0 additions) and creates v3 documents", () => {
    assert.equal(CURRENT_SCHEMA_VERSION, 3);
    assert.equal(LAYOUT_DOCUMENT_CODEC.currentVersion, 3);
    assert.deepEqual(LAYOUT_DOCUMENT_CODEC.migrations.map((m) => [m.from, m.to]), [[1, 2], [2, 3]]);
    for (const doc of [...allDocs(), allFeaturesDoc()]) assert.equal(doc.schemaVersion, 3);
  });

  it("technical details: 12 optional text fields, strict; suggestApplied is a log kind", () => {
    const doc = allFeaturesDoc();
    const ws = doc.layout.workstations[0]!;
    const all = { method: "m", pressureFoot: "p", feedDog: "f", needlePlate: "n", needleSize: "14", needlePoint: "SES", needleThread: "t", bobinThread: "b", directIssuePcs: "40", pieceFlow: "pf", rpm: "4500", notes: "line 1\nline 2" };
    const withAll = { ...doc, layout: { ...doc.layout, workstations: [{ ...ws, techDetails: all }, ...doc.layout.workstations.slice(1)] } };
    assert.equal(checkStorable(withAll).ok, true);
    const empty = { ...doc, layout: { ...doc.layout, workstations: [{ ...ws, techDetails: {} }, ...doc.layout.workstations.slice(1)] } };
    assert.equal(validateLayoutDocument(empty).ok, true);
    const unknownKey = { ...doc, layout: { ...doc.layout, workstations: [{ ...ws, techDetails: { bobbinThread: "x" } }, ...doc.layout.workstations.slice(1)] } };
    const r1 = validateLayoutDocument(unknownKey);
    assert.equal(r1.ok, false);
    if (!r1.ok) assert.match(r1.issues.join(" "), /techDetails.*bobbinThread/);
    const numeric = { ...doc, layout: { ...doc.layout, workstations: [{ ...ws, techDetails: { rpm: 4500 } }, ...doc.layout.workstations.slice(1)] } };
    assert.equal(validateLayoutDocument(numeric).ok, false);
    const logged = { ...doc, changeLog: [...doc.changeLog, { ...doc.changeLog[0]!, kind: "suggestApplied" }] };
    assert.equal(validateLayoutDocument(logged).ok, true);
    assert.equal(validateLayoutDocument({ ...doc, schemaVersion: 1 }).ok, false, "the schema itself accepts only the current version");
  });

  it("technical details never change an evaluation", () => {
    const doc = allFeaturesDoc();
    const withDetails = { ...doc, layout: { ...doc.layout, workstations: doc.layout.workstations.map((w) => ({ ...w, techDetails: { rpm: "4000", notes: "x" } })) } };
    assert.equal(evaluationFingerprint(evaluateDocument(withDetails)), evaluationFingerprint(evaluateDocument(doc)));
  });
});

describe("Phase 4d-5 — migration v1 → v2 (G2)", () => {
  it("every 4b fixture stored as v1 reads as v2, flagged migrated, content identical; the parsed record is untouched", () => {
    for (const doc of [...allDocs(), allFeaturesDoc()]) {
      const text = v1Text(doc);
      const r = readRecordText(text, LAYOUT_DOCUMENT_CODEC);
      assert.equal(r.kind, "ok", r.kind === "unreadable" ? r.issues.join("; ") : "");
      if (r.kind !== "ok") continue;
      assert.equal(r.migratedFrom, 1);
      assert.equal(r.storedVersion, 1);
      assert.deepStrictEqual(r.doc, doc);
      assert.equal(evaluationFingerprint(evaluateDocument(r.doc)), evaluationFingerprint(evaluateDocument(doc)));
    }
  });

  it("a v1 record that is not a valid v1 document stays unreadable (nothing is guessed)", () => {
    const bad = { ...asV1(allFeaturesDoc()), name: 42 };
    const r = readRecordText(JSON.stringify(bad), LAYOUT_DOCUMENT_CODEC);
    assert.equal(r.kind, "unreadable");
    if (r.kind === "unreadable") assert.match(r.reason, /after migration from v1/);
    const withV2Field = asV1(allFeaturesDoc());
    (withV2Field as { changeLog: { kind: string }[] }).changeLog[0]!.kind = "suggestApplied";
    assert.equal(readRecordText(JSON.stringify(withV2Field), LAYOUT_DOCUMENT_CODEC).kind, "ok", "v1 → v2 is a strict superset");
  });

  it("repository: v1 records are listed and loaded as migrated; the index is rebuilt for the new schema", () => {
    const { env, draft } = storedV1();
    const listed = env.core.list();
    assert.ok(listed.ok);
    if (!listed.ok) return;
    assert.equal(listed.value.problems.length, 0);
    assert.deepEqual(listed.value.summaries.map((x) => x.schemaVersion).sort(), [1, 1]);
    const got = env.core.get("v1-draft");
    assert.ok(got.ok);
    if (got.ok) {
      assert.equal(got.value.migratedFrom, 1);
      assert.deepStrictEqual(got.value.doc, draft);
    }
    const index = JSON.parse(env.store.getItem("nlb.layouts.index") ?? "{}") as { schemaVersion?: number };
    assert.equal(index.schemaVersion, CURRENT_SCHEMA_VERSION);
  });

  it("an approved v1 record is never rewritten: list, get, edit-draft, copy, export, import", () => {
    const { env, approvedId, approvedText } = storedV1();
    const key = `nlb.layout.${approvedId}`;
    env.core.list();
    for (let i = 0; i < 3; i++) env.core.get(approvedId);
    const draft = env.core.createDraftFrom(approvedId, "edit");
    assert.ok(draft.ok);
    if (draft.ok) {
      assert.equal(draft.value.schemaVersion, CURRENT_SCHEMA_VERSION);
      assert.equal(JSON.parse(env.store.getItem(`nlb.layout.${draft.value.versionId}`) as string).schemaVersion, CURRENT_SCHEMA_VERSION);
    }
    assert.equal(env.core.saveAsCopy(approvedId, "copy").ok, true);
    assert.equal(env.core.saveDraft({ ...(env.core.get(approvedId) as { ok: true; value: { doc: LayoutDocument } }).value.doc, name: "x" }, 2).ok, false);
    const exported = env.core.exportBackup();
    assert.ok(exported.ok);
    assert.equal(env.store.getItem(key), approvedText);
    if (!exported.ok) return;
    assert.ok(exported.value.file.records.some((r) => r.versionId === approvedId && r.schemaVersion === 1), "exported exactly as stored");
    const target = setup();
    const preview = target.core.previewImport(exported.value.text);
    assert.ok(preview.ok);
    if (!preview.ok) return;
    assert.ok(preview.value.items.some((i) => i.reason.includes("stored in schema v1")));
    assert.equal(target.core.commitImport(preview.value).ok, true);
    assert.equal(target.store.getItem(key), approvedText, "imported with its original v1 bytes");
  });

  it("saving a migrated draft writes v2 after keeping the v1 text as a pre-migration backup; an unchanged save writes nothing", () => {
    const { env, draft, raw } = storedV1();
    const before = env.store.snapshot();
    const same = env.core.saveDraft(draft, 1);
    assert.ok(same.ok && same.value.status === "unchanged");
    assert.deepEqual(env.store.snapshot(), before, "an identical save leaves the v1 record as it is");
    const saved = env.core.saveDraft({ ...draft, name: "Saved in v2" }, 1);
    assert.ok(saved.ok && saved.value.status === "saved");
    const stored = JSON.parse(env.store.getItem("nlb.layout.v1-draft") as string) as LayoutDocument;
    assert.equal(stored.schemaVersion, CURRENT_SCHEMA_VERSION);
    assert.equal(stored.name, "Saved in v2");
    assert.equal(env.store.getItem("nlb.backup.premigration.v1-draft"), raw["nlb.layout.v1-draft"]);
    const again = env.core.saveDraft({ ...stored, name: "Again" }, 2);
    assert.ok(again.ok);
    assert.equal(env.store.getItem("nlb.backup.premigration.v1-draft"), raw["nlb.layout.v1-draft"], "the first backup is kept");
    const got = env.core.get("v1-draft");
    assert.ok(got.ok && got.value.migratedFrom === null);
  });

  it("an older (v1) app meeting v2 records lists them as unsupported and keeps them", () => {
    const { env } = storedV1();
    env.core.saveDraft({ ...allFeaturesDoc({ layoutId: "v1-layout", versionId: "v1-draft" }), name: "v2 era" }, 1);
    const appV1: DocumentCodec<LayoutDocument> = {
      currentVersion: 1,
      migrations: [],
      decode: (r) => {
        const v = validateLayoutDocument({ ...r, schemaVersion: CURRENT_SCHEMA_VERSION });
        return v.ok ? { ok: true, doc: v.doc } : { ok: false, issues: v.issues };
      },
      encode: (doc) => ({ ...doc, schemaVersion: 1 }) as unknown as RawRecord,
    };
    const old = setup(env.store.snapshot(), {}, { codec: appV1 });
    const before = old.store.getItem("nlb.layout.v1-draft");
    const listed = old.core.list();
    assert.ok(listed.ok);
    if (listed.ok) assert.equal(listed.value.problems.find((p) => p.versionId === "v1-draft")?.state, "unsupported");
    const got = old.core.get("v1-draft");
    assert.equal(!got.ok && got.error.code, "UNSUPPORTED_SCHEMA");
    assert.equal(old.core.deleteDraft("v1-draft").ok, false);
    assert.equal(old.store.getItem("nlb.layout.v1-draft"), before);
  });
});
