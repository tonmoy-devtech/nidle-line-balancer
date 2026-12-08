// Phase 4d-3 — field parsing, add N (D7/E6), removal dry-run (E3), renumber helpers,
// support usage vs the engine, Manual SMV set / confirm / replace (D9), settings (E2).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit, type LayoutEdit } from "../../layoutEdits.ts";
import { initEditor, layoutDocumentReducer, type EditorAction, type EditorState } from "../../layoutDocumentReducer.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { suggestBlockers } from "../../layoutReadiness.ts";
import { checkSettingField, parseNumberText } from "../../fieldParsing.ts";
import { addWorkstationsEdit, currentOrder, moveInOrder, removalPreview, renumberPreview, supportUsage } from "../../board/workstationActions.ts";
import { workstationViews } from "../../board/boardSelectors.ts";
import { allFeaturesDoc, deepFreeze, feasibleDoc } from "../phase4b/phase4bFixtures.ts";

const apply = (s: EditorState, ...actions: EditorAction[]) => actions.reduce((acc, a) => layoutDocumentReducer(deepFreeze(acc), a), s);
const edit = (e: LayoutEdit): EditorAction => ({ type: "edit", edit: e, at: "2026-11-29T10:00:00.000Z" });

describe("Phase 4d-3 — typed numbers (E1/E2)", () => {
  it("parses storable numbers only; never rounds", () => {
    assert.deepEqual(parseNumberText("45"), { ok: true, value: 45 });
    assert.deepEqual(parseNumberText(" 61.25 "), { ok: true, value: 61.25 });
    assert.deepEqual(parseNumberText("1e3"), { ok: true, value: 1000 });
    assert.deepEqual(parseNumberText("", { allowEmpty: true }), { ok: true, value: null });
    for (const bad of ["", "abc", "NaN", "Infinity", "-Infinity", "-0", "1,5"]) assert.equal(parseNumberText(bad).ok, false, bad);
    assert.deepEqual(parseNumberText("-5"), { ok: true, value: -5 }, "out of range is stored; the engine reports it");
  });
  it("settings use the 4c wizard rules (E2): invalid input is refused, never adjusted", () => {
    assert.deepEqual(checkSettingField("plannedMP", "12"), { ok: true, value: 12 });
    for (const t of ["2.5", "0", "", "x", "-0"]) assert.equal(checkSettingField("plannedMP", t).ok, false, t);
    assert.deepEqual(checkSettingField("targetOutputPerHour", ""), { ok: true, value: null });
    assert.equal(checkSettingField("targetOutputPerHour", "0").ok, false);
    assert.equal(checkSettingField("targetEfficiencyPct", "100").ok, true);
    assert.equal(checkSettingField("targetEfficiencyPct", "100.5").ok, false);
    assert.equal(checkSettingField("expectedNptPct", "100").ok, false);
    assert.equal(checkSettingField("expectedNptPct", "-0").ok, false);
    assert.deepEqual(checkSettingField("expectedNptPct", "4.25"), { ok: true, value: 4.25 });
    // Input limit: at most MAX_EXPECTED_NPT_PCT (10 %); 10 itself is allowed.
    assert.deepEqual(checkSettingField("expectedNptPct", "10"), { ok: true, value: 10 });
    assert.deepEqual(checkSettingField("expectedNptPct", "0"), { ok: true, value: 0 });
    const over = checkSettingField("expectedNptPct", "10.5");
    assert.equal(over.ok, false);
    assert.match((over as { error: string }).error, /between 0 and 10 %/);
    assert.equal(checkSettingField("expectedNptPct", "11").ok, false);
    assert.equal(checkSettingField("balanceTolerancePct", "-1").ok, false);
  });
  it("a valid settings patch applies exactly; support-mode switch keeps both values", () => {
    const doc = allFeaturesDoc();
    const r = applyEdit(doc.layout, { kind: "updateSettings", patch: { expectedNptPct: 4.25, supportMode: "minutes" } });
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.layout.settings.expectedNptPct, 4.25);
    assert.ok(r.effects.some((e) => /Both the minutes and the pieces values are kept/.test(e.message)));
    assert.deepEqual(r.layout.workstations.find((w) => w.id === "ws-8")!.supportOps.map((x) => [x.supportMin, x.supportPcs]), [[10, 200], [12, 300]]);
  });
});

describe("Phase 4d-3 — add N workstations (D7, E6)", () => {
  it("one batch, next free numbers, nothing renumbered, one undo step", () => {
    const doc = feasibleDoc();
    const r = addWorkstationsEdit("3", "SNLS");
    assert.ok(r.ok);
    if (!r.ok) return;
    const before = doc.layout.workstations.map((w) => `${w.id}:${w.no}`);
    const s = apply(initEditor(doc), edit(r.edit));
    assert.equal(s.past.length, 1);
    const ws = s.doc.layout.workstations;
    assert.deepEqual(ws.slice(0, before.length).map((w) => `${w.id}:${w.no}`), before);
    const max = Math.max(...doc.layout.workstations.map((w) => w.no));
    assert.deepEqual(ws.slice(before.length).map((w) => [w.no, w.mcType, w.avMin, w.assignOps.length]), [[max + 1, "SNLS", 60, 0], [max + 2, "SNLS", 60, 0], [max + 3, "SNLS", 60, 0]]);
    assert.deepStrictEqual(apply(s, { type: "undo" }).doc, doc);
  });
  it("refuses 0, 51, 2.5, empty and text", () => {
    for (const t of ["0", "51", "2.5", "", "two"]) assert.equal(addWorkstationsEdit(t, "").ok, false, t);
    const one = addWorkstationsEdit("1", "");
    assert.deepEqual(one.ok && one.edit, { kind: "addWorkstation" });
  });
});

describe("Phase 4d-3 — removal dry-run (E3)", () => {
  it("lists exactly the edit's effects; non-empty needs a dialog; merged is refused; empty is simple", () => {
    const layout = allFeaturesDoc().layout;
    const p = removalPreview(layout, "ws-5");
    assert.ok(p.ok);
    if (!p.ok) return;
    const real = applyEdit(layout, { kind: "removeWorkstation", wsId: "ws-5" });
    assert.ok(real.ok);
    if (real.ok) assert.deepEqual(p.value.effects, real.effects);
    assert.equal(p.value.simple, false);
    assert.ok(p.value.effects.some((e) => e.kind === "manualSmvSectionEmptied"), "M-SMV drop is announced");
    const merged = removalPreview(layout, "ws-6");
    assert.ok(!merged.ok && /Unmerge it first/.test(merged.error));
    const added = applyEdit(layout, { kind: "addWorkstation" });
    assert.ok(added.ok);
    if (added.ok) {
      const empty = removalPreview(added.layout, "ws-9");
      assert.ok(empty.ok && empty.value.simple);
    }
    assert.equal(removalPreview(layout, "nope").ok, false);
  });
  it("removal is undoable to the complete document, D9 log entry included", () => {
    const doc = allFeaturesDoc();
    const s = apply(initEditor(doc), edit({ kind: "removeWorkstation", wsId: "ws-5" }));
    assert.equal(s.doc.changeLog.at(-1)?.kind, "manualSmvDropped");
    assert.deepStrictEqual(apply(s, { type: "undo" }).doc, doc);
  });
});

describe("Phase 4d-3 — renumber helpers", () => {
  const layout = allFeaturesDoc().layout;
  it("moves up / down, ignores moves past the ends, previews only changed numbers", () => {
    const order = currentOrder(layout);
    assert.deepEqual(order, ["ws-1", "ws-2", "ws-3", "ws-4", "ws-5", "ws-6", "ws-7", "ws-8"]);
    assert.deepEqual(moveInOrder(order, 0, -1), order);
    assert.deepEqual(moveInOrder(order, 7, 1), order);
    const moved = moveInOrder(moveInOrder(order, 5, -1), 4, -1);
    assert.deepEqual(moved.slice(3, 7), ["ws-6", "ws-4", "ws-5", "ws-7"]);
    assert.deepEqual(renumberPreview(layout, moved), [{ wsId: "ws-6", from: 6, to: 4 }, { wsId: "ws-4", from: 4, to: 5 }, { wsId: "ws-5", from: 5, to: 6 }]);
    const r = applyEdit(layout, { kind: "renumberWorkstations", order: moved });
    assert.ok(r.ok);
    if (r.ok) assert.deepEqual(r.layout.mergeConfigs, [{ id: 12, wsIds: [4, 7] }], "merges follow the new numbers");
  });
});

describe("Phase 4d-3 — support usage matches the engine (F7 inputs)", () => {
  it("minutes mode: WS total > 0 is what the engine budgets; else per-op minutes; pieces mode: pieces", () => {
    const doc = allFeaturesDoc(); // pieces mode
    const minutes = { ...doc, layout: { ...doc.layout, settings: { ...doc.layout.settings, supportMode: "minutes" as const } } };
    const e = evaluateDocument(minutes);
    const m8 = e.metrics.workstations.find((w) => w.id === "ws-8")!; // supMin 70
    const m4 = e.metrics.workstations.find((w) => w.id === "ws-4")!; // supMin 0, op supportMin 15
    assert.equal(supportUsage(minutes.layout.workstations[7]!, minutes.layout.settings), "wsTotal");
    assert.equal(m8.supportBudget, 70);
    assert.equal(supportUsage(minutes.layout.workstations[3]!, minutes.layout.settings), "perOperationMinutes");
    assert.equal(m4.supportBudget, 15);
    assert.equal(supportUsage(doc.layout.workstations[3]!, doc.layout.settings), "perOperationPieces");
    const p4 = evaluateDocument(doc).metrics.workstations.find((w) => w.id === "ws-4")!;
    const entry = p4.entries.find((x) => x.role === "support")!;
    assert.equal(p4.supportBudget, 40 * entry.effectiveSmv, "pieces × effective SMV (engine value)");
  });
});

describe("Phase 4d-3 — Manual SMV set / confirm / replace (D9)", () => {
  it("set applies through the engine; 0 removes the override", () => {
    const doc = feasibleDoc();
    const ws = doc.layout.workstations.find((w) => w.assignOps.length >= 1)!;
    const s = apply(initEditor(doc), edit({ kind: "setManualSmv", wsId: ws.id, section: "assign", value: 0.05 }));
    const m = evaluateDocument(s.doc).metrics.workstations.find((x) => x.id === ws.id)!;
    assert.equal(m.assignManualSmv, 0.05);
    const s0 = apply(s, edit({ kind: "setManualSmv", wsId: ws.id, section: "assign", value: 0 }));
    assert.equal(evaluateDocument(s0.doc).metrics.workstations.find((x) => x.id === ws.id)!.assignManualSmv, null);
  });
  it("confirm and replace clear the review, log it, and lift the AI Suggest block; undo restores the review", () => {
    const moved = apply(initEditor(allFeaturesDoc()), edit({ kind: "moveOperation", seq: 4, fromWsId: "ws-5", toWsId: "ws-1" }));
    assert.equal(suggestBlockers(moved.doc).length, 1);
    const confirmed = apply(moved, { type: "confirmManualSmv", wsId: "ws-5", section: "assign", at: "2026-11-29T11:00:00.000Z" });
    assert.equal(confirmed.doc.changeLog.at(-1)?.kind, "manualSmvConfirmed");
    assert.equal(suggestBlockers(confirmed.doc).length, 0);
    const replaced = apply(moved, edit({ kind: "setManualSmv", wsId: "ws-5", section: "assign", value: 0.12 }));
    assert.equal(replaced.doc.changeLog.at(-1)?.kind, "manualSmvReplaced");
    assert.equal(suggestBlockers(replaced.doc).length, 0);
    assert.equal(apply(confirmed, { type: "undo" }).doc.manualSmvReviews.length, 1);
  });
});

describe("Phase 4d-3 — board values after each action equal the engine", () => {
  it("Av, explicit assigned minutes, WS support, device, machine — view models read the engine", () => {
    const doc = feasibleDoc();
    const ws = doc.layout.workstations[0]!;
    const steps: LayoutEdit[] = [
      { kind: "setAvailableMinutes", wsId: ws.id, minutes: 75 },
      { kind: "setAssignedMinutes", wsId: ws.id, minutes: 50 },
      { kind: "setWorkstationSupportMinutes", wsId: ws.id, minutes: 12.5 },
      { kind: "setDevice", wsId: ws.id, deviceId: "D-9" },
      { kind: "setMachineType", wsId: ws.id, mcType: "ZZ-UNKNOWN" },
      { kind: "setAssignedMinutes", wsId: ws.id, minutes: null },
    ];
    let s = initEditor(doc);
    for (const st of steps) {
      s = apply(s, edit(st));
      assert.equal(s.lastError, null, st.kind);
      const e = evaluateDocument(s.doc);
      const v = workstationViews(s.doc, e).find((x) => x.ws.id === ws.id)!;
      assert.equal(v.metrics, e.metrics.workstations.find((x) => x.id === ws.id));
    }
    const final = s.doc.layout.workstations[0]!;
    assert.deepEqual([final.avMin, final.assignMin, final.supMin, final.deviceId, final.mcType], [75, null, 12.5, "D-9", "ZZ-UNKNOWN"], "stored exactly as given");
    assert.equal(s.past.length, steps.length, "one undo step each");
  });
});
