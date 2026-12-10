// Phase 4d (4d-1 / 4d-2) — batch edit, rename (D18), board view models, drops, typed lists, bulk, previews.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit, type LayoutEdit } from "../../layoutEdits.ts";
import { initEditor, isDirty, layoutDocumentReducer, type EditorAction, type EditorState } from "../../layoutDocumentReducer.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { boardBlocks, issueGroups, operationViews, outputNullReason, predictedBottleneckSeqs, workstationViews } from "../../board/boardSelectors.ts";
import { bulkMove, bulkUnassign, listEdits, parseWsList, planDrop, previewEdit } from "../../board/boardEdits.ts";
import { allFeaturesDoc, deepFreeze, feasibleDoc, setup } from "../phase4b/phase4bFixtures.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

const apply = (s: EditorState, ...actions: EditorAction[]) => actions.reduce((acc, a) => layoutDocumentReducer(deepFreeze(acc), a), s);
const edit = (e: LayoutEdit): EditorAction => ({ type: "edit", edit: e, at: "2026-11-28T10:00:00.000Z" });
const ws = (doc: LayoutDocument, id: string) => doc.layout.workstations.find((w) => w.id === id)!;

describe("Phase 4d — batch edit (atomic, one undo step)", () => {
  it("applies edits in order and concatenates effects", () => {
    const base = deepFreeze(allFeaturesDoc().layout);
    const r = applyEdit(base, {
      kind: "batch", label: "t", edits: [
        { kind: "setDevice", wsId: "ws-1", deviceId: "A" },
        { kind: "moveOperation", seq: 4, fromWsId: "ws-5", toWsId: "ws-1" },
      ]
    });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.layout.workstations[0]!.deviceId, "A");
    assert.deepEqual(r.layout.workstations[0]!.assignOps.map((x) => x.seq), [1, 4]);
    assert.ok(r.effects.some((e) => e.kind === "manualSmvMembership"), "D9 effects survive inside a batch");
  });

  it("is all or nothing: a refused step refuses the batch and names it", () => {
    const base = deepFreeze(allFeaturesDoc().layout);
    const r = applyEdit(base, {
      kind: "batch", label: "Bulk", edits: [
        { kind: "setDevice", wsId: "ws-1", deviceId: "A" },
        { kind: "setDevice", wsId: "nope", deviceId: "B" },
      ]
    });
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.reason, /Bulk: step 2 of 2 was refused, so nothing was changed/);
    assert.equal(applyEdit(base, { kind: "batch", label: "x", edits: [] }).ok, false);
  });

  it("is one undo step, and undo restores the complete document", () => {
    const s0 = initEditor(allFeaturesDoc());
    const s1 = apply(s0, edit({
      kind: "batch", label: "t", edits: [
        { kind: "unassignOperation", seq: 1, wsId: "ws-1" },
        { kind: "assignOperation", seq: 1, wsId: "ws-2" },
        { kind: "moveOperation", seq: 4, fromWsId: "ws-5", toWsId: "ws-1" },
      ]
    }));
    assert.equal(s1.past.length, 1);
    const back = apply(s1, { type: "undo" });
    assert.deepStrictEqual(back.doc, s0.doc);
    assert.deepStrictEqual(evaluateDocument(back.doc), evaluateDocument(s0.doc));
  });
});

describe("Phase 4d — D18 rename", () => {
  it("renames exactly as typed, is undoable / redoable, marks dirty, and saves without a new version", () => {
    const doc = allFeaturesDoc();
    const s1 = apply(initEditor(doc), { type: "rename", name: "  Line 3 — night shift " });
    assert.equal(s1.doc.name, "  Line 3 — night shift ");
    assert.equal(isDirty(s1), true);
    const undone = apply(s1, { type: "undo" });
    assert.equal(undone.doc.name, doc.name);
    assert.equal(isDirty(undone), false);
    assert.equal(apply(undone, { type: "redo" }).doc.name, "  Line 3 — night shift ");
    const { core } = setup();
    assert.equal(core.create(doc).ok, true);
    const saved = core.saveDraft(s1.doc, 1);
    assert.ok(saved.ok && saved.value.status === "saved");
    if (saved.ok) {
      assert.equal(saved.value.doc.versionId, doc.versionId);
      assert.equal(saved.value.doc.versionNo, 1);
      assert.equal(saved.value.doc.revision, 2);
      assert.equal(saved.value.doc.name, "  Line 3 — night shift ");
    }
    assert.equal(core.list().ok && core.list().ok ? (core.list() as { ok: true; value: { summaries: unknown[] } }).value.summaries.length : -1, 1);
  });

  it("refuses a blank name and any rename of an approved version; same name adds no step", () => {
    const s = apply(initEditor(allFeaturesDoc()), { type: "rename", name: "   " });
    assert.equal(s.lastError?.code, "INVALID_ARGUMENT");
    assert.equal(s.past.length, 0);
    assert.equal(apply(initEditor(allFeaturesDoc()), { type: "rename", name: allFeaturesDoc().name }).past.length, 0);
    const doc = feasibleDoc();
    const approved: LayoutDocument = { ...doc, status: "approved", approval: { by: "x", note: "", at: "t", engineVersion: "1.0.0", kpiSnapshot: {} as never } };
    const r = apply(initEditor(approved), { type: "rename", name: "New" });
    assert.equal(r.lastError?.code, "IMMUTABLE");
    assert.equal(r.doc.name, doc.name);
  });
});

describe("Phase 4d — board view models read the engine", () => {
  for (const [name, doc] of [["all features", allFeaturesDoc()], ["AI Suggest layout", feasibleDoc()]] as const) {
    it(`${name}: every number equals the engine evaluation`, () => {
      const e = evaluateDocument(doc);
      const views = workstationViews(doc, e);
      assert.equal(views.length, doc.layout.workstations.length);
      for (const v of views) {
        const m = e.metrics.workstations.find((x) => x.id === v.ws.id)!;
        assert.equal(v.metrics, m, "same engine object");
        assert.deepEqual(v.errors, [...e.metrics.warnings, ...e.constraints.warnings].filter((w) => w.wsNo === v.ws.no && w.severity === "error"));
        for (const c of v.assigned) {
          const entry = m.entries.find((x) => x.seq === c.seq && x.role === "assign")!;
          assert.equal(c.allocatedMinutes, entry?.allocatedMinutes ?? null);
          assert.equal(c.effectiveSmv, entry?.effectiveSmv ?? null);
          assert.deepEqual(c.splitWith, e.metrics.operations.find((o) => o.seq === c.seq)!.assignedWsNos.filter((n) => n !== v.ws.no));
        }
      }
      for (const o of operationViews(doc, e)) assert.equal(o.metrics, e.metrics.operations.find((x) => x.seq === o.op.seq) ?? null);
      const groups = issueGroups(e);
      assert.equal(groups.minuteViolations, e.metrics.minuteViolations);
      assert.equal(groups.errorCount, e.metrics.warnings.filter((w) => w.severity === "error").length + e.constraints.errorCount);
    });
  }

  it("merged units become one frame; standalone WS stay single, in WS order", () => {
    const doc = allFeaturesDoc();
    const blocks = boardBlocks(workstationViews(doc, evaluateDocument(doc)));
    const merged = blocks.filter((b) => b.kind === "merged");
    assert.equal(merged.length, 1);
    assert.deepEqual(merged[0]!.kind === "merged" && merged[0]!.views.map((v) => v.ws.no), [6, 7]);
    assert.equal(blocks.length, doc.layout.workstations.length - 1);
  });

  it("null output KPIs carry the engine's reason", () => {
    const doc = allFeaturesDoc();
    assert.match(outputNullReason(evaluateDocument(doc)) ?? "", /minute rule fails on WS8/);
    const ok = feasibleDoc();
    assert.equal(outputNullReason(evaluateDocument(ok)), null);
    const r = applyEdit(ok.layout, { kind: "unassignOperation", seq: ok.layout.workstations[0]!.assignOps[0]!.seq, wsId: ok.layout.workstations[0]!.id });
    assert.ok(r.ok);
    if (r.ok) assert.match(outputNullReason(evaluateDocument({ ...ok, layout: r.layout })) ?? "", /1 operation is unassigned/);
  });
});

describe("Phase 4d — drops (D4)", () => {
  const layout = allFeaturesDoc().layout;
  it("chip drop moves; Ctrl drop adds a split; a duplicate target is refused", () => {
    const move = planDrop(layout, { kind: "chip", seq: 1, fromWsId: "ws-1" }, "ws-6", false);
    assert.deepEqual(move.kind === "edit" && move.edit, { kind: "moveOperation", seq: 1, fromWsId: "ws-1", toWsId: "ws-6" });
    const split = planDrop(layout, { kind: "chip", seq: 1, fromWsId: "ws-1" }, "ws-6", true);
    assert.deepEqual(split.kind === "edit" && split.edit, { kind: "assignOperation", seq: 1, wsId: "ws-6" });
    assert.equal(planDrop(layout, { kind: "chip", seq: 2, fromWsId: "ws-2" }, "ws-3", false).kind, "none");
  });
  it("OB-table drop: unassigned → assign; on one WS → move; split → choose the source", () => {
    const un = applyEdit(layout, { kind: "unassignOperation", seq: 1, wsId: "ws-1" });
    assert.ok(un.ok);
    if (un.ok) assert.deepEqual(planDrop(un.layout, { kind: "op", seq: 1 }, "ws-6", false), { kind: "edit", edit: { kind: "assignOperation", seq: 1, wsId: "ws-6" }, description: "Assign operation 1 to WS6" });
    assert.deepEqual((planDrop(layout, { kind: "op", seq: 1 }, "ws-6", false) as { edit: LayoutEdit }).edit, { kind: "moveOperation", seq: 1, fromWsId: "ws-1", toWsId: "ws-6" });
    assert.deepEqual(planDrop(layout, { kind: "op", seq: 2 }, "ws-6", false), { kind: "chooseSource", seq: 2, fromWsIds: ["ws-2", "ws-3"] });
    assert.equal(planDrop(layout, { kind: "op", seq: 2 }, "ws-6", true).kind, "edit");
  });
});

describe("Phase 4d — typed ASN / Sup lists (D8)", () => {
  const doc = allFeaturesDoc();
  it("parses strictly; invalid tokens and duplicates are errors", () => {
    assert.deepEqual(parseWsList(" 3, 4 "), { ok: true, nos: [3, 4] });
    assert.deepEqual(parseWsList("WS3 ws4;5"), { ok: true, nos: [3, 4, 5] });
    assert.deepEqual(parseWsList(""), { ok: true, nos: [] });
    assert.equal(parseWsList("3,x").ok, false);
    assert.equal(parseWsList("3,3").ok, false);
    assert.equal(parseWsList("2.5").ok, false);
    assert.equal(parseWsList("0").ok, false);
  });
  it("unknown WS numbers are refused and nothing is built (no auto-create, no renumber)", () => {
    const r = listEdits(doc.layout, 1, "assign", "1, 99");
    assert.equal(r.ok, false);
    if (!r.ok) assert.match(r.error, /WS99 does not exist\. Existing: 1, 2, 3, 4, 5, 6, 7, 8\. .*never created/);
  });
  it("builds the exact diff as one batch; no change → nothing", () => {
    const r = listEdits(doc.layout, 2, "assign", "3, 6");
    assert.ok(r.ok && r.edit);
    if (!r.ok || !r.edit) return;
    assert.deepEqual(r.edit, {
      kind: "batch", label: "ASN WS of operation 2", edits: [
        { kind: "unassignOperation", seq: 2, wsId: "ws-2" },
        { kind: "assignOperation", seq: 2, wsId: "ws-6" },
      ]
    });
    const applied = applyEdit(doc.layout, r.edit);
    assert.ok(applied.ok);
    const same = listEdits(doc.layout, 2, "assign", "3,2");
    assert.ok(same.ok && same.edit === null);
    const sup = listEdits(doc.layout, 5, "support", "");
    assert.deepEqual(sup.ok && sup.edit, { kind: "removeSupport", seq: 5, wsId: "ws-4" });
    const addSup = listEdits(doc.layout, 3, "support", "1");
    assert.deepEqual(addSup.ok && addSup.edit, { kind: "addSupport", seq: 3, wsId: "ws-1", supportMin: 0, supportPcs: 0 });
  });
});

describe("Phase 4d — bulk actions (atomic)", () => {
  const layout = allFeaturesDoc().layout;
  it("bulk unassign covers chips and every WS of selected OB rows, without duplicates", () => {
    const r = bulkUnassign(layout, { chips: [{ wsId: "ws-1", seq: 1 }], ops: [2, 1] });
    assert.ok(r.ok);
    if (!r.ok || r.edit.kind !== "batch") return;
    assert.equal(r.edit.edits.length, 3);
    const applied = applyEdit(layout, r.edit);
    assert.ok(applied.ok);
    if (applied.ok) assert.equal(evaluateLayoutOk(applied.layout), 2);
  });
  it("bulk move refuses split OB ops and builds one batch otherwise", () => {
    assert.equal(bulkMove(layout, { chips: [], ops: [2] }, "ws-6").ok, false);
    const r = bulkMove(layout, { chips: [{ wsId: "ws-1", seq: 1 }], ops: [3] }, "ws-6");
    assert.ok(r.ok);
    if (r.ok) {
      const applied = applyEdit(layout, r.edit);
      assert.ok(applied.ok);
      if (applied.ok) assert.deepEqual(applied.layout.workstations.find((w) => w.id === "ws-6")!.assignOps.map((x) => x.seq), [6, 1, 3]);
    }
  });
});

function evaluateLayoutOk(layout: LayoutDocument["layout"]): number {
  return evaluateDocument({ ...allFeaturesDoc(), layout }).metrics.kpis.unassignedOperationCount;
}

describe("Phase 4d — D3/D5 constraint-breaking moves are allowed and previewed by the engine", () => {
  it("moving an OVL op onto a FL workstation is allowed; the engine reports the mismatch; the preview names it", () => {
    const doc = feasibleDoc();
    const before = evaluateDocument(doc);
    // A sewing-machine operation (OVL) moved onto a workstation of another machine type (SNLS).
    const from = doc.layout.workstations.find((w) => w.mcType === "OVL" && w.assignOps.some((r) => doc.layout.ob.find((o) => o.seq === r.seq)?.mcType === "OVL"))!;
    const seq = from.assignOps.find((r) => doc.layout.ob.find((o) => o.seq === r.seq)?.mcType === "OVL")!.seq;
    const target = doc.layout.workstations.find((w) => w.mcType === "SNLS")!;
    assert.ok(from && target, "fixture has OVL and SNLS stations");
    const e: LayoutEdit = { kind: "moveOperation", seq, fromWsId: from.id, toWsId: target.id };
    const preview = previewEdit(doc, before, e);
    assert.ok(preview.ok);
    if (!preview.ok) return;
    assert.ok(preview.newErrors.some((w) => w.code === "MACHINE_TYPE_MISMATCH"), JSON.stringify(preview.newErrors.map((w) => w.code)));
    assert.equal(preview.feasibleAfter, false);
    const s = apply(initEditor(doc), edit(e));
    assert.equal(s.lastError, null, "not blocked");
    assert.equal(ws(s.doc, target.id).assignOps.some((r) => r.seq === seq), true, "not corrected");
    assert.equal(evaluateDocument(s.doc).feasible, false);
  });
  it("an impossible edit is reported by the preview without throwing", () => {
    const doc = feasibleDoc();
    const p = previewEdit(doc, evaluateDocument(doc), { kind: "moveOperation", seq: 9999, fromWsId: "x", toWsId: "y" });
    assert.equal(p.ok, false);
  });
});

describe("Predicted bottleneck operations (KPI strip, simplification Phase 2)", () => {
  it("are exactly the operations whose predicted workload equals the engine's predicted bottleneck", () => {
    const e = evaluateDocument(feasibleDoc());
    const b = e.metrics.kpis.predictedBottleneckWorkload;
    assert.ok(b !== null);
    const seqs = predictedBottleneckSeqs(e);
    assert.ok(seqs.length > 0);
    const max = Math.max(...e.metrics.operations.map((o) => o.predictedWorkload ?? -Infinity));
    assert.equal(max, b, "the engine's predicted bottleneck is the largest predicted workload");
    assert.deepEqual(seqs, e.metrics.operations.filter((o) => o.predictedWorkload === b).map((o) => o.seq));
  });
  it("is empty when the engine has no predicted bottleneck (an operation is unassigned)", () => {
    const doc = feasibleDoc();
    const ws = doc.layout.workstations[0]!;
    const seq = ws.assignOps[0]!.seq;
    const r = applyEdit(doc.layout, { kind: "unassignOperation", seq, wsId: ws.id });
    assert.ok(r.ok);
    const e = evaluateDocument({ ...doc, layout: (r as { layout: typeof doc.layout }).layout });
    assert.equal(e.metrics.kpis.predictedBottleneckWorkload, null);
    assert.deepEqual(predictedBottleneckSeqs(e), []);
  });
});

describe("Balance notes are listed apart from warnings (simplification)", () => {
  const e = evaluateDocument(feasibleDoc());
  const g = issueGroups(e);
  const all = [...e.metrics.warnings, ...e.constraints.warnings];
  it("every OVER_UCL / UNDER_LCL finding is a balance note, and only those", () => {
    const expected = all.filter((w) => w.code === "OVER_UCL" || w.code === "UNDER_LCL");
    assert.ok(expected.length > 0, "the fixture has control-limit findings");
    assert.deepEqual(g.balanceNotes, expected);
    assert.ok(![...g.warnings, ...g.info].some((w) => w.code === "OVER_UCL" || w.code === "UNDER_LCL"));
  });
  it("nothing is lost and the engine severities are unchanged", () => {
    const nonErrors = all.filter((w) => w.severity !== "error");
    assert.equal(g.warnings.length + g.info.length + g.balanceNotes.length, nonErrors.length);
    assert.ok(g.balanceNotes.every((w) => (w.code === "OVER_UCL" ? w.severity === "warning" : w.severity === "info")));
  });
});
