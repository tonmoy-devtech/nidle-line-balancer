// Phase 4b — backup export / import (E1–E5, A2).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { backupChecksum, type BackupFile } from "../../storage/backup.ts";
import { evaluateDocument } from "../../../../utils/line-balancing/evaluationContext.ts";
import { allDocs, allFeaturesDoc, feasibleDoc, setup } from "../../../../utils/line-balancing/tests/phase4b/phase4bFixtures.ts";

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string; message: string } }): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
};

function populated() {
  const ctx = setup();
  for (const d of allDocs().slice(0, 6)) must(ctx.core.create(d));
  must(ctx.core.create(allFeaturesDoc()));
  const fd = feasibleDoc();
  const approvedSource = { ...fd, layoutId: "appr-lay", versionId: "appr-v1" };
  must(ctx.core.create(approvedSource));
  must(ctx.core.approve("appr-v1", 1, { by: "IE", note: "ok" }));
  must(ctx.core.createDraftFrom("appr-v1", "edit"));
  must(ctx.core.setArchived("feat-v1", true));
  return ctx;
}

const recordKeys = (snap: Record<string, string>) => Object.fromEntries(Object.entries(snap).filter(([k]) => k.startsWith("nlb.layout.")));

describe("Phase 4b — E backup", () => {
  it("E1/A2: export → clear → import gives identical records, archive markers and engine results", () => {
    const { store, core } = populated();
    const before = recordKeys(store.snapshot());
    const exported = must(core.exportBackup());
    assert.equal(exported.recordCount, Object.keys(before).length);
    assert.equal(exported.file.checksum.value, backupChecksum(exported.file));

    const fresh = setup();
    const preview = must(fresh.core.previewImport(exported.text));
    assert.equal(preview.counts.new, Object.keys(before).length);
    assert.equal(preview.counts.copy + preview.counts.invalid + preview.counts.unsupported, 0);
    const result = must(fresh.core.commitImport(preview));
    assert.equal(result.added, Object.keys(before).length);
    assert.deepStrictEqual(recordKeys(fresh.store.snapshot()), before);
    assert.deepStrictEqual(must(fresh.core.list()).summaries.filter((s) => s.archived).map((s) => s.versionId), ["feat-v1"]);
    for (const id of Object.keys(before).map((k) => k.slice("nlb.layout.".length))) {
      const a = must(core.get(id)).doc;
      const b = must(fresh.core.get(id)).doc;
      assert.deepStrictEqual(b, a);
      assert.deepStrictEqual(evaluateDocument(b), evaluateDocument(a));
    }
    const approved = must(fresh.core.get("appr-v1")).doc;
    assert.equal(approved.status, "approved");
    assert.equal(approved.approval?.by, "IE");
  });

  it("E2: a changed byte, a truncated file, a wrong format or version are rejected; storage unchanged", () => {
    const { core } = populated();
    const text = must(core.exportBackup()).text;
    const target = setup();
    must(target.core.create(allFeaturesDoc({ layoutId: "other", versionId: "other-v1" })));
    const before = target.store.snapshot();
    const file = JSON.parse(text) as BackupFile;
    const variants: [string, string, RegExp][] = [
      ["changed byte", text.replace('"by": "IE"', '"by": "IF"'), /checksum does not match/],
      ["truncated", text.slice(0, Math.floor(text.length / 2)), /not valid JSON/],
      ["wrong format", JSON.stringify({ ...file, format: "something-else" }), /not a NIDLE line-balancer backup/],
      ["wrong version", JSON.stringify({ ...file, formatVersion: 2 }), /format version 2 is not supported/],
      ["no checksum", JSON.stringify({ ...file, checksum: undefined }), /missing required parts/],
      ["duplicate ids", (() => {
        const dup = { ...file, records: [...file.records, file.records[0]] };
        return JSON.stringify({ ...dup, checksum: { algorithm: "SHA-256", value: backupChecksum(dup as BackupFile) } });
      })(), /same version id more than once/],
    ];
    for (const [name, t, pattern] of variants) {
      const r = target.core.previewImport(t);
      assert.equal(r.ok, false, name);
      if (!r.ok) {
        assert.equal(r.error.code, "IMPORT_REJECTED", name);
        assert.match(r.error.message + r.error.details.join(" "), pattern, name);
      }
    }
    assert.deepStrictEqual(target.store.snapshot(), before);
  });

  it("E3: importing the same file twice adds nothing the second time", () => {
    const { core } = populated();
    const text = must(core.exportBackup()).text;
    const target = setup();
    must(target.core.commitImport(must(target.core.previewImport(text))));
    const after1 = target.store.snapshot();
    const preview2 = must(target.core.previewImport(text));
    assert.equal(preview2.counts.identical, preview2.items.length);
    const result2 = must(target.core.commitImport(preview2));
    assert.equal(result2.added + result2.copied, 0);
    assert.deepStrictEqual(target.store.snapshot(), after1);
    // Importing into the very storage it came from is also a no-op.
    const selfPreview = must(core.previewImport(text));
    assert.equal(selfPreview.counts.identical, selfPreview.items.length);
  });

  it("E4: same id with different content is imported as a copy; existing approved and draft records untouched", () => {
    const source = populated();
    const text = must(source.core.exportBackup()).text;
    const target = populated();
    // Make the target differ from the file for one draft and keep the approved one identical-but-for-a-note.
    must(target.core.saveDraft({ ...must(target.core.get("feat-v1")).doc, name: "Changed here" }, 1));
    const file = JSON.parse(text) as BackupFile;
    const appr = file.records.find((r) => r.versionId === "appr-v1") as Record<string, any>;
    appr.approval.note = "different note in the file";
    const changed = { ...file, checksum: { algorithm: "SHA-256" as const, value: backupChecksum(file) } };
    const before = target.store.snapshot();
    const preview = must(target.core.previewImport(JSON.stringify(changed)));
    const byId = Object.fromEntries(preview.items.map((i) => [i.versionId, i.action]));
    assert.equal(byId["feat-v1"], "copy");
    assert.equal(byId["appr-v1"], "copy");
    const result = must(target.core.commitImport(preview));
    assert.equal(result.copied, 2);
    for (const [k, v] of Object.entries(before)) {
      if (k.startsWith("nlb.layout.")) assert.equal(target.store.getItem(k), v, `${k} untouched`);
    }
    const copies = result.newVersionIds.map((id) => must(target.core.get(id)).doc);
    for (const c of copies) {
      assert.equal(c.status, "draft");
      assert.equal(c.approval, null);
      assert.equal(c.origin.kind, "import");
      assert.equal(c.versionNo, 1);
      assert.equal(c.changeLog.at(-1)?.kind, "imported");
    }
    assert.ok(copies.some((c) => c.origin.sourceVersionId === "appr-v1" && /approved by IE/.test(c.changeLog.at(-1)?.message ?? "")));
  });

  it("E5: a write failure part-way through an import rolls back every key it wrote", () => {
    const { core } = populated();
    const text = must(core.exportBackup()).text;
    const target = setup();
    must(target.core.create(allFeaturesDoc({ layoutId: "keep", versionId: "keep-v1" })));
    const before = target.store.snapshot();
    const preview = must(target.core.previewImport(text));
    let writes = 0;
    target.store.options.failWrite = (key) => (key.startsWith("nlb.layout.") && ++writes === 4 ? new Error("disk error") : null);
    const r = target.core.commitImport(preview);
    assert.equal(r.ok, false);
    target.store.options.failWrite = undefined;
    assert.deepStrictEqual(target.store.snapshot(), before);
  });

  it("invalid and newer-schema records in a file are listed and not imported; unreadable entries are carried, never imported", () => {
    const { store, core } = populated();
    store.setItem("nlb.layout.broken", "{{{");
    store.setItem("nlb.layout.future", JSON.stringify({ schemaVersion: 9, versionId: "future" }));
    const exported = must(core.exportBackup());
    assert.equal(exported.unreadableCount, 1);
    assert.equal(exported.file.unreadable[0]?.raw, "{{{");
    const file = exported.file;
    file.records.push({ schemaVersion: 1, versionId: "bad", name: "half a document" });
    file.checksum.value = backupChecksum(file);
    const target = setup();
    const preview = must(target.core.previewImport(JSON.stringify(file)));
    assert.equal(preview.counts.unsupported, 1);
    assert.equal(preview.counts.invalid, 1);
    assert.equal(preview.fileUnreadable, 1);
    const result = must(target.core.commitImport(preview));
    assert.equal(result.rejected, 2);
    assert.equal(target.store.getItem("nlb.layout.bad"), null);
    assert.equal(target.store.getItem("nlb.layout.future"), null);
    assert.equal(target.store.getItem("nlb.layout.broken"), null);
  });

  it("a draft for a lineage that already has an open draft is imported as a copy", () => {
    const source = setup();
    must(source.core.create(allFeaturesDoc({ layoutId: "lin", versionId: "lin-v1" })));
    const text = must(source.core.exportBackup()).text;
    const target = setup();
    must(target.core.create(allFeaturesDoc({ layoutId: "lin", versionId: "lin-other" })));
    const preview = must(target.core.previewImport(text));
    assert.equal(preview.items[0]?.action, "copy");
  });

  it("selected-lineage export contains only that lineage", () => {
    const { core } = populated();
    const exported = must(core.exportBackup(["appr-lay"]));
    assert.deepEqual([...new Set(exported.file.records.map((r) => r.layoutId))], ["appr-lay"]);
    assert.equal(exported.recordCount, 2);
  });
});
