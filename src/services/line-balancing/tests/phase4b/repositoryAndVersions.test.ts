// Phase 4b — round trip (A1), versions and saving (B1–B8), corrupted storage (D1, D6–D9).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LocalLayoutRepository } from "../../storage/localLayoutRepository.ts";
import { createLayoutDocumentCore } from "../../layoutDocument.service.ts";
import { quotaError } from "../../storage/keyValueStore.ts";
import { approvedKpiSnapshot, evaluateDocument } from "../../../../utils/line-balancing/evaluationContext.ts";
import {
  allDocs,
  allFeaturesDoc,
  fakeClock,
  feasibleDoc,
  sequence,
  setup,
} from "../../../../utils/line-balancing/tests/phase4b/phase4bFixtures.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

const must = <T>(r: { ok: true; value: T } | { ok: false; error: { code: string; message: string } }): T => {
  if (!r.ok) throw new Error(`${r.error.code}: ${r.error.message}`);
  return r.value;
};

describe("Phase 4b — A1 round-trip fidelity", () => {
  it("every AI Suggest document and the all-features document reload deep-equal, with deep-equal engine results", () => {
    const { store, core } = setup();
    const docs = [...allDocs(), allFeaturesDoc()];
    assert.ok(docs.length >= 13, `${docs.length} documents`);
    for (const doc of docs) must(core.create(doc));
    // A brand-new repository over the same storage (as after a page reload).
    const reloaded = new LocalLayoutRepository(store);
    for (const doc of docs) {
      const loaded = must(reloaded.get(doc.versionId));
      assert.deepStrictEqual(loaded.doc, doc);
      assert.equal(loaded.migratedFrom, null);
      assert.deepStrictEqual(evaluateDocument(loaded.doc), evaluateDocument(doc));
    }
  });

  it("absent, null and numeric assignMin all survive exactly", () => {
    const { core, repo } = setup();
    const doc = allFeaturesDoc();
    must(core.create(doc));
    const ws = must(repo.get(doc.versionId)).doc.layout.workstations;
    assert.equal("assignMin" in ws[0]!, false);
    assert.equal(ws[1]!.assignMin, null);
    assert.equal(ws[2]!.assignMin, 50);
    assert.equal(must(repo.get(doc.versionId)).doc.layout.settings.targetOutputPerHour, null);
  });

  it("the all-features document really has a minute-rule violation and pcs support mode (it covers those paths)", () => {
    const e = evaluateDocument(allFeaturesDoc());
    assert.ok(e.metrics.minuteViolations.length > 0);
    assert.equal(e.feasible, false);
    assert.equal(allFeaturesDoc().layout.settings.supportMode, "pcs");
  });
});

describe("Phase 4b — B versions and saving", () => {
  it("B1: a draft save bumps the revision; an identical save writes nothing", () => {
    const { store, core } = setup();
    const doc = allFeaturesDoc();
    must(core.create(doc));
    const writes = store.writeCount;
    const same = must(core.saveDraft(doc, 1));
    assert.equal(same.status, "unchanged");
    assert.equal(same.doc.revision, 1);
    assert.equal(store.writeCount, writes, "identical save must not write");
    const saved = must(core.saveDraft({ ...doc, name: "Renamed" }, 1));
    assert.equal(saved.status, "saved");
    assert.equal(saved.doc.revision, 2);
    assert.notEqual(saved.doc.updatedAt, doc.updatedAt);
    assert.deepStrictEqual(must(core.get(doc.versionId)).doc, saved.doc);
  });

  it("B2: two saves from the same revision (two tabs): the second is a CONFLICT and the first is kept", () => {
    const { core } = setup();
    const doc = allFeaturesDoc();
    must(core.create(doc));
    must(core.saveDraft({ ...doc, name: "Tab A" }, 1));
    const b = core.saveDraft({ ...doc, name: "Tab B" }, 1);
    assert.equal(b.ok, false);
    if (!b.ok) {
      assert.equal(b.error.code, "CONFLICT");
      assert.equal(b.error.stored?.name, "Tab A");
    }
    assert.equal(must(core.get(doc.versionId)).doc.name, "Tab A");
  });

  it("a stale tab that saves content identical to the stored revision gets 'unchanged', not a conflict", () => {
    const { core } = setup();
    const doc = allFeaturesDoc();
    must(core.create(doc));
    const a = must(core.saveDraft({ ...doc, name: "Same" }, 1));
    const b = must(core.saveDraft({ ...doc, name: "Same" }, 1));
    assert.equal(b.status, "unchanged");
    assert.equal(b.doc.revision, a.doc.revision);
  });

  it("a save cannot change identity fields", () => {
    const { core } = setup();
    const doc = allFeaturesDoc();
    must(core.create(doc));
    for (const patch of [{ versionNo: 7 }, { layoutId: "other" }, { createdAt: "2020-01-01T00:00:00.000Z" }, { origin: { kind: "copy" as const, sourceVersionId: null } }]) {
      const r = core.saveDraft({ ...doc, ...patch }, 1);
      assert.equal(r.ok, false);
      if (!r.ok) assert.equal(r.error.code, "INVALID_DOCUMENT");
    }
  });

  it("B3/B4: approval needs a feasible layout; the approved record is byte-immutable afterwards", () => {
    const { core, repo } = setup();
    const bad = allFeaturesDoc();
    must(core.create(bad));
    const refused = core.approve(bad.versionId, 1, { by: "QA", note: "" });
    assert.equal(refused.ok, false);
    if (!refused.ok) assert.equal(refused.error.code, "NOT_FEASIBLE");

    const doc = feasibleDoc();
    must(core.create(doc));
    assert.equal(core.approve(doc.versionId, 1, { by: "   ", note: "" }).ok, false, "blank approver refused");
    const approved = must(core.approve(doc.versionId, 1, { by: "Line IE", note: "ok for Monday" }));
    assert.equal(approved.status, "approved");
    assert.equal(approved.approval?.by, "Line IE");
    assert.equal(approved.approval?.kpiSnapshot.feasible, true);
    assert.equal(approved.changeLog.at(-1)?.kind, "approved");
    const raw = must(repo.getRaw(doc.versionId));

    // Every operation that could touch it:
    const attempts = [
      core.saveDraft({ ...approved, name: "x" }, approved.revision),
      core.saveDraft({ ...approved, status: "draft", approval: null } as LayoutDocument, approved.revision),
      core.approve(doc.versionId, approved.revision, { by: "Again", note: "" }),
      core.deleteDraft(doc.versionId),
    ];
    for (const r of attempts) assert.equal(r.ok, false);
    must(core.createDraftFrom(doc.versionId, "edit"));
    must(core.setArchived(doc.versionId, true));
    must(core.setArchived(doc.versionId, false));
    must(core.saveAsCopy(doc.versionId, "Copy"));
    must(core.exportBackup());
    assert.equal(must(repo.getRaw(doc.versionId)), raw, "approved bytes must never change");
  });

  it("B5: editing an approved version creates draft v+1; a second draft is DRAFT_EXISTS", () => {
    const { core } = setup();
    const doc = feasibleDoc();
    must(core.create(doc));
    must(core.approve(doc.versionId, 1, { by: "IE", note: "" }));
    const v2 = must(core.createDraftFrom(doc.versionId, "edit"));
    assert.equal(v2.versionNo, 2);
    assert.equal(v2.parentVersionId, doc.versionId);
    assert.equal(v2.layoutId, doc.layoutId);
    assert.equal(v2.status, "draft");
    assert.equal(v2.approval, null);
    assert.notEqual(v2.versionId, doc.versionId);
    const again = core.createDraftFrom(doc.versionId, "edit");
    assert.equal(again.ok, false);
    if (!again.ok) {
      assert.equal(again.error.code, "DRAFT_EXISTS");
      assert.equal(again.error.draftVersionId, v2.versionId);
    }
    assert.equal(core.createDraftFrom(v2.versionId, "edit").ok, false, "a draft is opened, not edited through a new draft");
  });

  it("B6: restoring an approved layout gives an equal draft and leaves the approved record untouched", () => {
    const { core, repo } = setup();
    const doc = feasibleDoc();
    must(core.create(doc));
    const approved = must(core.approve(doc.versionId, 1, { by: "IE", note: "" }));
    const raw = must(repo.getRaw(doc.versionId));
    const v2 = must(core.createDraftFrom(doc.versionId, "edit"));
    must(core.approve(v2.versionId, 1, { by: "IE", note: "" }));
    const restored = must(core.createDraftFrom(doc.versionId, "restore"));
    assert.equal(restored.versionNo, 3);
    assert.equal(restored.origin.kind, "restore");
    assert.equal(restored.origin.sourceVersionId, doc.versionId);
    assert.deepStrictEqual(restored.layout, approved.layout);
    assert.deepStrictEqual(restored.rules, approved.rules);
    assert.deepStrictEqual(restored.context, approved.context);
    // Its evaluation reproduces the approval-time KPIs exactly.
    assert.deepStrictEqual(approvedKpiSnapshot(evaluateDocument(restored)), approved.approval?.kpiSnapshot);
    assert.equal(must(repo.getRaw(doc.versionId)), raw);
  });

  it("B7: archive markers never change a version record", () => {
    const { core, repo } = setup();
    const doc = allFeaturesDoc();
    must(core.create(doc));
    const raw = must(repo.getRaw(doc.versionId));
    must(core.setArchived(doc.versionId, true));
    assert.equal(must(core.list()).summaries[0]?.archived, true);
    assert.equal(must(core.get(doc.versionId)).archived, true);
    must(core.setArchived(doc.versionId, false));
    assert.equal(must(core.list()).summaries[0]?.archived, false);
    assert.equal(must(repo.getRaw(doc.versionId)), raw);
  });

  it("B8: drafts can be deleted; approved versions cannot", () => {
    const { core } = setup();
    const draft = allFeaturesDoc();
    must(core.create(draft));
    must(core.deleteDraft(draft.versionId));
    assert.equal(core.get(draft.versionId).ok, false);
    const doc = feasibleDoc();
    must(core.create(doc));
    must(core.approve(doc.versionId, 1, { by: "IE", note: "" }));
    const r = core.deleteDraft(doc.versionId);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.code, "IMMUTABLE");
  });

  it("save as copy starts a new lineage and never carries the approval", () => {
    const { core } = setup();
    const doc = feasibleDoc();
    must(core.create(doc));
    must(core.approve(doc.versionId, 1, { by: "IE", note: "" }));
    const copy = must(core.saveAsCopy(doc.versionId, "My copy"));
    assert.notEqual(copy.layoutId, doc.layoutId);
    assert.equal(copy.versionNo, 1);
    assert.equal(copy.status, "draft");
    assert.equal(copy.approval, null);
    assert.equal(copy.name, "My copy");
    assert.equal(copy.origin.kind, "copy");
    assert.deepStrictEqual(copy.layout, doc.layout);
  });

  it("creating a second v1 for a lineage that has an open draft is refused", () => {
    const { core } = setup();
    const doc = allFeaturesDoc();
    must(core.create(doc));
    const r = core.create(allFeaturesDoc({ layoutId: doc.layoutId, versionId: "other-v" }));
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.code, "DRAFT_EXISTS");
  });

  it("version ids are unique: an id collision from the generator is retried, an explicit duplicate refused", () => {
    const { store } = setup();
    const repo = new LocalLayoutRepository(store);
    let n = 0;
    const ids = ["dup", "dup", "fresh-1", "fresh-2", "fresh-3"];
    const core = createLayoutDocumentCore({ repo, clock: fakeClock(), newId: () => ids[n++] ?? `x-${n}` });
    const doc = feasibleDoc();
    must(core.create({ ...doc, versionId: "dup" }));
    must(core.approve("dup", 1, { by: "IE", note: "" }));
    const v2 = must(core.createDraftFrom("dup", "edit"));
    assert.equal(v2.versionId, "fresh-1");
    const twice = repo.insert({ ...allFeaturesDoc(), versionId: "fresh-1" });
    assert.equal(twice.ok, false);
  });
});

describe("Phase 4b — D corrupted storage", () => {
  const seeded = () => {
    const ctx = setup();
    const a = allFeaturesDoc({ layoutId: "lay-a", versionId: "ver-a" });
    const b = allFeaturesDoc({ layoutId: "lay-b", versionId: "ver-b" });
    must(ctx.core.create(a));
    must(ctx.core.create(b));
    return { ...ctx, a, b };
  };

  it("D1: invalid JSON in one record: reported unreadable, the others load, raw text kept", () => {
    const { store, core } = seeded();
    store.setItem("nlb.layout.ver-a", "{\"schemaVersion\":1, broken");
    const listed = must(core.list());
    assert.deepEqual(listed.summaries.map((s) => s.versionId), ["ver-b"]);
    assert.equal(listed.problems[0]?.state, "unreadable");
    assert.match(listed.problems[0]?.reason ?? "", /Not valid JSON/);
    assert.equal(store.getItem("nlb.layout.ver-a"), "{\"schemaVersion\":1, broken");
    const got = core.get("ver-a");
    assert.equal(got.ok, false);
    if (!got.ok) assert.equal(got.error.code, "UNREADABLE");
    // The app never overwrites or deletes it.
    assert.equal(core.saveDraft(allFeaturesDoc({ layoutId: "lay-a", versionId: "ver-a" }), 1).ok, false);
    assert.equal(core.deleteDraft("ver-a").ok, false);
    assert.equal(store.getItem("nlb.layout.ver-a"), "{\"schemaVersion\":1, broken");
    const health = must(core.health());
    assert.equal(health.unreadable.length, 1);
    assert.equal(health.readableCount, 1);
  });

  it("D2/D3/D4/D5 through storage: wrong types, missing fields, unknown fields, 1e999", () => {
    const { store, core } = seeded();
    const base = JSON.parse(store.getItem("nlb.layout.ver-a") as string);
    const variants: [string, string][] = [
      ["wrong type", JSON.stringify({ ...base, revision: "1" })],
      ["missing", JSON.stringify((() => { const d = structuredClone(base); delete d.layout.settings; return d; })())],
      ["unknown", JSON.stringify({ ...base, surprise: true })],
      ["1e999", (store.getItem("nlb.layout.ver-a") as string).replace('"avMin":60', '"avMin":1e999')],
    ];
    for (const [name, text] of variants) {
      store.setItem("nlb.layout.ver-a", text);
      const got = core.get("ver-a");
      assert.equal(got.ok, false, name);
      if (!got.ok) {
        assert.equal(got.error.code, "UNREADABLE", name);
        assert.ok(got.error.details.length > 0, `${name}: issues listed`);
      }
      assert.equal(store.getItem("nlb.layout.ver-a"), text, `${name}: kept as is`);
      assert.deepEqual(must(core.list()).summaries.map((s) => s.versionId), ["ver-b"]);
    }
  });

  it("a record whose versionId does not match its key is unreadable", () => {
    const { store, core } = seeded();
    store.setItem("nlb.layout.ver-x", store.getItem("nlb.layout.ver-a") as string);
    const health = must(core.health());
    assert.equal(health.unreadable.length, 1);
    assert.match(health.unreadable[0]?.reason ?? "", /does not match its storage key/);
  });

  it("D6: index missing, not JSON, wrong shape, stale, or missing a record → rebuilt and reported", () => {
    const corruptions: [string, (s: ReturnType<typeof seeded>["store"]) => void][] = [
      ["missing", (s) => s.removeItem("nlb.layouts.index")],
      ["not JSON", (s) => s.setItem("nlb.layouts.index", "[[[")],
      ["wrong shape", (s) => s.setItem("nlb.layouts.index", JSON.stringify({ indexFormat: 1, entries: [{ nope: 1 }] }))],
      ["points at a missing record", (s) => s.removeItem("nlb.layout.ver-b")],
      ["missing a record", (s) => {
        const idx = JSON.parse(s.getItem("nlb.layouts.index") as string);
        idx.entries = idx.entries.slice(0, 1);
        s.setItem("nlb.layouts.index", JSON.stringify(idx));
      }],
      ["out of date", (s) => {
        const rec = JSON.parse(s.getItem("nlb.layout.ver-a") as string);
        rec.name = "Edited elsewhere with a longer name";
        s.setItem("nlb.layout.ver-a", JSON.stringify(rec));
      }],
    ];
    for (const [name, corrupt] of corruptions) {
      const { store, core } = seeded();
      corrupt(store);
      const listed = must(core.list());
      assert.ok(listed.indexRepaired, `${name}: reported`);
      const expected = name === "points at a missing record" ? ["ver-a"] : ["ver-a", "ver-b"];
      assert.deepEqual(listed.summaries.map((s) => s.versionId).sort(), expected, name);
      if (name === "out of date") assert.equal(listed.summaries.find((s) => s.versionId === "ver-a")?.name, "Edited elsewhere with a longer name");
      // Second read uses the rebuilt index.
      assert.equal(must(core.list()).indexRepaired, null, `${name}: rebuilt index is used next time`);
    }
  });

  it("damaged archive list and store marker are reported, kept as backups, and never block reading", () => {
    const { store, core } = seeded();
    store.setItem("nlb.layouts.lifecycle", "garbage");
    store.setItem("nlb.store.meta", "{oops");
    const health = must(core.health());
    assert.ok(health.lifecycleProblem);
    assert.ok(health.storeFormatProblem);
    assert.equal(must(core.list()).summaries.length, 2);
    must(core.setArchived("ver-a", true));
    assert.equal(store.getItem("nlb.layouts.lifecycle.damaged"), "garbage");
    assert.equal(store.getItem("nlb.store.meta.damaged"), "{oops");
  });

  it("storage written by a newer app version is read-only here", () => {
    const { store, core } = seeded();
    store.setItem("nlb.store.meta", JSON.stringify({ storeFormat: 2 }));
    assert.equal(must(core.list()).summaries.length, 2);
    const r = core.saveDraft({ ...must(core.get("ver-a")).doc, name: "x" }, 1);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.code, "UNSUPPORTED_SCHEMA");
    assert.equal(must(core.health()).readOnly, true);
  });

  it("D7: storage unavailable: every call returns STORAGE_UNAVAILABLE, nothing throws", () => {
    const { store, core } = seeded();
    store.options.unavailable = true;
    const doc = allFeaturesDoc({ layoutId: "lay-c", versionId: "ver-c" });
    const results = [
      core.list(), core.get("ver-a"), core.create(doc), core.saveDraft(doc, 1), core.approve("ver-a", 1, { by: "x", note: "" }),
      core.createDraftFrom("ver-a", "restore"), core.setArchived("ver-a", true), core.deleteDraft("ver-a"), core.exportBackup(), core.previewImport("{}"),
    ];
    for (const r of results) {
      assert.equal(r.ok, false);
      if (!r.ok) assert.ok(["STORAGE_UNAVAILABLE", "IMPORT_REJECTED"].includes(r.error.code), r.error.code);
    }
    const health = must(core.health());
    assert.equal(health.available, false);
    // No storage object at all (blocked site data).
    const none = createLayoutDocumentCore({ repo: new LocalLayoutRepository(null), clock: fakeClock(), newId: sequence() });
    const r = none.create(doc);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.code, "STORAGE_UNAVAILABLE");
    assert.equal(must(none.health()).available, false);
  });

  it("D8: quota exceeded while saving: QUOTA_EXCEEDED and every key byte-identical", () => {
    const { store, core } = seeded();
    const before = store.snapshot();
    store.options.quotaChars = JSON.stringify(before).length + 100;
    const big = allFeaturesDoc({ layoutId: "lay-c", versionId: "ver-c" });
    const created = core.create(big);
    assert.equal(created.ok, false);
    if (!created.ok) assert.equal(created.error.code, "QUOTA_EXCEEDED");
    const saved = core.saveDraft({ ...must(core.get("ver-a")).doc, name: "n".repeat(50_000) }, 1);
    assert.equal(saved.ok, false);
    if (!saved.ok) assert.equal(saved.error.code, "QUOTA_EXCEEDED");
    assert.deepStrictEqual(store.snapshot(), before);
  });

  it("D9: the index write fails after the record write → rolled back; if the rollback also fails the record is found on the next read", () => {
    // (a) rollback works: storage unchanged, error reported.
    {
      const { store, core } = seeded();
      const before = store.snapshot();
      store.options.failWrite = (key) => (key === "nlb.layouts.index" ? quotaError() : null);
      const r = core.create(allFeaturesDoc({ layoutId: "lay-c", versionId: "ver-c" }));
      assert.equal(r.ok, false);
      store.options.failWrite = undefined;
      assert.deepStrictEqual(store.snapshot(), before);
    }
    // (b) the store breaks after the record write: record stays, index is stale → next read rebuilds and finds it.
    {
      const { store, core } = seeded();
      let broken = false;
      store.options.failWrite = (key) => {
        if (key === "nlb.layouts.index") broken = true;
        return broken ? new Error("device error") : null;
      };
      const r = core.create(allFeaturesDoc({ layoutId: "lay-c", versionId: "ver-c" }));
      assert.equal(r.ok, false);
      store.options.failWrite = undefined;
      const listed = must(core.list());
      assert.ok(listed.indexRepaired);
      assert.ok(listed.summaries.some((s) => s.versionId === "ver-c"));
    }
  });
});

