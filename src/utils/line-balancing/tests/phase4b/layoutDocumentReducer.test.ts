// Phase 4b — editor reducer: undo / redo (G4), D9 review lifecycle and change history.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { initEditor, isDirty, layoutDocumentReducer, UNDO_LIMIT, type EditorAction, type EditorState } from "../../layoutDocumentReducer.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { approvalBlockers, suggestBlockers } from "../../layoutReadiness.ts";
import { allFeaturesDoc, deepFreeze, feasibleDoc, setup } from "./phase4bFixtures.ts";
import type { LayoutEdit } from "../../layoutEdits.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

let tick = 0;
const at = () => `2026-11-28T10:00:${String(tick++ % 60).padStart(2, "0")}.000Z`;
const edit = (e: LayoutEdit): EditorAction => ({ type: "edit", edit: e, at: at() });
const apply = (s: EditorState, ...actions: EditorAction[]) => actions.reduce((acc, a) => layoutDocumentReducer(deepFreeze(acc), a), s);
const kinds = (s: EditorState) => s.doc.changeLog.map((e) => e.kind);

describe("Phase 4b — G4 undo / redo", () => {
  it("undo and redo restore exact earlier states (layout, reviews, change log) and the engine recalculates", () => {
    const s0 = initEditor(allFeaturesDoc());
    const e0 = evaluateDocument(s0.doc);
    const s1 = apply(s0, edit({ kind: "moveOperation", seq: 4, fromWsId: "ws-5", toWsId: "ws-1" }));
    const s2 = apply(s1, edit({ kind: "setAvailableMinutes", wsId: "ws-2", minutes: 45 }));
    assert.equal(s2.doc.manualSmvReviews.length, 1);
    const back1 = apply(s2, { type: "undo" });
    assert.deepStrictEqual(back1.doc, s1.doc);
    const back0 = apply(back1, { type: "undo" });
    assert.deepStrictEqual(back0.doc, s0.doc);
    assert.deepStrictEqual(evaluateDocument(back0.doc), e0, "recalculated result equals the original");
    assert.equal(back0.doc.manualSmvReviews.length, 0, "the D9 review disappears with the undo");
    assert.equal(apply(back0, { type: "undo" }), back0, "nothing more to undo");
    const fwd = apply(back0, { type: "redo" }, { type: "redo" });
    assert.deepStrictEqual(fwd.doc, s2.doc);
    assert.deepStrictEqual(evaluateDocument(fwd.doc), evaluateDocument(s2.doc));
    assert.equal(apply(fwd, { type: "redo" }), fwd);
  });

  it("a new edit after undo clears redo; a failed edit adds no step and reports the error", () => {
    const s = apply(initEditor(allFeaturesDoc()), edit({ kind: "setDevice", wsId: "ws-1", deviceId: "A" }), { type: "undo" });
    assert.equal(s.future.length, 1);
    const s2 = apply(s, edit({ kind: "setDevice", wsId: "ws-1", deviceId: "B" }));
    assert.equal(s2.future.length, 0);
    const bad = apply(s2, edit({ kind: "setAvailableMinutes", wsId: "nope", minutes: 1 }));
    assert.equal(bad.past.length, s2.past.length);
    assert.deepStrictEqual(bad.doc, s2.doc);
    assert.equal(bad.lastError?.code, "UNKNOWN_WORKSTATION");
  });

  it(`keeps ${UNDO_LIMIT} steps; the 51st drops the oldest`, () => {
    let s = initEditor(allFeaturesDoc());
    for (let i = 1; i <= UNDO_LIMIT + 1; i++) s = apply(s, edit({ kind: "setDevice", wsId: "ws-1", deviceId: `D${i}` }));
    assert.equal(s.past.length, UNDO_LIMIT);
    for (let i = 0; i < UNDO_LIMIT; i++) s = apply(s, { type: "undo" });
    assert.equal(s.doc.layout.workstations[0]?.deviceId, "D1", "the original state (D-1) is beyond the limit");
  });

  it("dirty tracks the last saved content; 'saved' keeps the undo history", () => {
    const doc = allFeaturesDoc();
    let s = initEditor(doc);
    assert.equal(isDirty(s), false);
    s = apply(s, edit({ kind: "setDevice", wsId: "ws-1", deviceId: "X" }));
    assert.equal(isDirty(s), true);
    s = apply(s, { type: "saved", doc: { ...s.doc, revision: 2 } });
    assert.equal(isDirty(s), false);
    assert.equal(s.past.length, 1);
    s = apply(s, { type: "undo" });
    assert.equal(isDirty(s), true);
  });

  it("an approved version cannot be edited in the editor", () => {
    const doc = feasibleDoc();
    const approved: LayoutDocument = { ...doc, status: "approved", approval: { by: "IE", note: "", at: "x", engineVersion: "1.0.0", kpiSnapshot: { feasible: true, layoutMP: 1, distinctOperators: 1, bottleneckWorkload: null, standardPaceOutput: null, plannedOutput: null, predictedOutput: null, balanceEfficiencyPct: null, plannedLineEfficiencyPct: null, predictedLineEfficiencyPct: null, minuteViolationCount: 0, metricErrorCount: 0, constraintErrorCount: 0 } } };
    const s = apply(initEditor(approved), edit({ kind: "setDevice", wsId: approved.layout.workstations[0]!.id, deviceId: "X" }));
    assert.equal(s.lastError?.code, "IMMUTABLE");
    assert.deepStrictEqual(s.doc, approved);
  });
});

describe("Phase 4b — D9 Manual SMV review lifecycle", () => {
  const moved = () => apply(initEditor(allFeaturesDoc()), edit({ kind: "moveOperation", seq: 4, fromWsId: "ws-5", toWsId: "ws-1" }));

  it("moving an op out raises a review: value kept, section marked, change history updated", () => {
    const s = moved();
    assert.deepEqual(s.doc.manualSmvReviews, [{ wsId: "ws-5", section: "assign", value: 0.2, confirmedSeqs: [4, 5], currentSeqs: [5] }]);
    assert.equal(kinds(s).at(-1), "manualSmvReviewRaised");
    assert.deepEqual(s.doc.layout.workstations.find((w) => w.id === "ws-5")?.assignOps.map((r) => r.manualSmv), [0.2]);
  });

  it("blocks AI Suggest and approval (and the service refuses approval) until resolved", () => {
    const s = moved();
    assert.equal(suggestBlockers(s.doc)[0]?.code, "MANUAL_SMV_UNCONFIRMED");
    assert.ok(approvalBlockers(s.doc, evaluateDocument(s.doc)).some((b) => b.code === "MANUAL_SMV_UNCONFIRMED"));
    // Through the service, on a feasible layout that has a pending review.
    const { core } = setup();
    const doc = feasibleDoc();
    const pending: LayoutDocument = { ...doc, manualSmvReviews: [{ wsId: doc.layout.workstations[0]!.id, section: "assign", value: 0.1, confirmedSeqs: [1, 2], currentSeqs: [1] }] };
    assert.equal(core.create(pending).ok, true);
    const r = core.approve(pending.versionId, 1, { by: "IE", note: "" });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.error.code, "UNRESOLVED_REVIEWS");
  });

  it("confirming keeps the value, clears the block and records the confirmation", () => {
    const s = apply(moved(), { type: "confirmManualSmv", wsId: "ws-5", section: "assign", at: "2026-11-28T11:00:00.000Z" });
    assert.deepEqual(s.doc.manualSmvReviews, []);
    const entry = s.doc.changeLog.at(-1);
    assert.equal(entry?.kind, "manualSmvConfirmed");
    assert.equal(entry?.value, 0.2);
    assert.deepEqual(entry?.seqs, [5]);
    assert.equal(entry?.at, "2026-11-28T11:00:00.000Z");
    assert.match(entry?.message ?? "", /WS5 assigned M-SMV 0.2 confirmed for operations \[5\] \(was set for \[4, 5\]\)/);
    assert.deepEqual(suggestBlockers(s.doc), []);
    // Undo brings the review back.
    assert.equal(apply(s, { type: "undo" }).doc.manualSmvReviews.length, 1);
  });

  it("entering a replacement resolves the review as replaced (old and new value recorded)", () => {
    const s = apply(moved(), edit({ kind: "setManualSmv", wsId: "ws-5", section: "assign", value: 0.12 }));
    assert.deepEqual(s.doc.manualSmvReviews, []);
    const entry = s.doc.changeLog.at(-1);
    assert.equal(entry?.kind, "manualSmvReplaced");
    assert.deepEqual([entry?.value, entry?.newValue], [0.2, 0.12]);
  });

  it("further changes update the review; returning to the confirmed membership clears it", () => {
    const s = apply(moved(), edit({ kind: "assignOperation", seq: 3, wsId: "ws-5" }));
    assert.deepEqual(s.doc.manualSmvReviews[0]?.currentSeqs, [3, 5]);
    assert.deepEqual(s.doc.manualSmvReviews[0]?.confirmedSeqs, [4, 5]);
    assert.equal(kinds(s).at(-1), "manualSmvReviewUpdated");
    const back = apply(s,
      edit({ kind: "unassignOperation", seq: 3, wsId: "ws-5" }),
      edit({ kind: "moveOperation", seq: 4, fromWsId: "ws-1", toWsId: "ws-5" }),
    );
    assert.deepEqual(back.doc.manualSmvReviews, []);
    assert.equal(kinds(back).at(-1), "manualSmvReviewCleared");
  });

  it("emptying the section drops the review and records the value that no longer applies", () => {
    const s = apply(moved(), edit({ kind: "unassignOperation", seq: 5, wsId: "ws-5" }));
    assert.deepEqual(s.doc.manualSmvReviews, []);
    assert.equal(kinds(s).at(-1), "manualSmvDropped");
    assert.equal(s.doc.changeLog.at(-1)?.value, 0.2);
  });

  it("confirming a section with nothing pending is an error, not a log entry", () => {
    const s = apply(initEditor(allFeaturesDoc()), { type: "confirmManualSmv", wsId: "ws-5", section: "assign", at: at() });
    assert.equal(s.lastError?.code, "NOT_FOUND");
    assert.equal(s.doc.changeLog.length, 1);
  });

  it("reviews and the change history survive save and reload exactly", () => {
    const { core, repo } = setup();
    const doc = allFeaturesDoc();
    assert.equal(core.create(doc).ok, true);
    const s = moved();
    const saved = core.saveDraft(s.doc, 1);
    assert.equal(saved.ok, true);
    const loaded = repo.get(doc.versionId);
    assert.equal(loaded.ok, true);
    if (loaded.ok) {
      assert.deepStrictEqual(loaded.value.doc.manualSmvReviews, s.doc.manualSmvReviews);
      assert.deepStrictEqual(loaded.value.doc.changeLog, s.doc.changeLog);
    }
  });
});
