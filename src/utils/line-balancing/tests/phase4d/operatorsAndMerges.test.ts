// Phase 4d-4 — operator candidates (D6/D10, safeguards 1–2), merge / unmerge (safeguard 3),
// Split Av (safeguard 4), groups with part (safeguard 5).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit, type LayoutEdit } from "../../layoutEdits.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { initEditor, layoutDocumentReducer, type EditorAction, type EditorState } from "../../layoutDocumentReducer.ts";
import { assignOperatorEdit, evaluateCandidates, filterCandidates, mergedMembers, rankCandidates, scopeTargets, unknownOperators, type Candidate } from "../../board/operatorCandidates.ts";
import { groupPartOptions, memberAssignedSmv, mergePreview, splitAvProposal, unmergedWorkstations } from "../../board/mergeActions.ts";
import { splitMergedAvailableMinutes } from "../../workstationMerge.ts";
import { EPSILON } from "../../lineBalancingConstants.ts";
import { allFeaturesDoc, deepFreeze, feasibleDoc } from "../phase4b/phase4bFixtures.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

const apply = (s: EditorState, ...actions: EditorAction[]) => actions.reduce((acc, a) => layoutDocumentReducer(deepFreeze(acc), a), s);
const edit = (e: LayoutEdit): EditorAction => ({ type: "edit", edit: e, at: "2026-11-29T12:00:00.000Z" });
const keyOf = (w: { code: string; message: string }) => `${w.code}|${w.message}`;

/** A feasible AI Suggest layout whose WS1 and WS2 are merged (no other change). */
function mergedFeasible(): LayoutDocument {
  const doc = feasibleDoc();
  const [a, b] = [...doc.layout.workstations].sort((x, y) => x.no - y.no);
  const r = applyEdit(doc.layout, { kind: "mergeWorkstations", wsIds: [a!.id, b!.id] });
  assert.ok(r.ok);
  return { ...doc, layout: (r as { layout: LayoutDocument["layout"] }).layout };
}

describe("Phase 4d-4 — operator candidates (D6, safeguard 1)", () => {
  const doc = feasibleDoc();
  const e = evaluateDocument(doc);
  const ws = doc.layout.workstations.find((w) => w.assignOps.length > 0)!;
  const list = evaluateCandidates(doc, e, ws.id, "ws");

  it("covers the whole snapshot; each candidate's findings are exactly the engine's diff against the current layout", () => {
    assert.equal(list.length, doc.context.operators.length);
    for (const c of list.slice(0, 12)) {
      const r = applyEdit(doc.layout, c.edit);
      assert.ok(r.ok);
      if (!r.ok) continue;
      const after = evaluateDocument({ ...doc, layout: r.layout });
      const all = (x: typeof e, sev: string) => [...x.metrics.warnings, ...x.constraints.warnings].filter((w) => w.severity === sev);
      const before = new Set(all(e, "error").map(keyOf));
      assert.deepEqual(c.newErrors.map(keyOf), all(after, "error").filter((w) => !before.has(keyOf(w))).map(keyOf), c.operator.id);
      assert.equal(c.predictedLoad, after.metrics.workstations.find((m) => m.id === ws.id)!.predictedLoad);
      const entries = after.metrics.workstations.find((m) => m.id === ws.id)!.entries.filter((x) => x.role === "assign");
      assert.deepEqual(c.performance.map((p) => [p.seq, p.performance, p.source, p.sampleCount]), entries.map((x) => [x.seq, x.performance.performance, x.performance.source, x.performance.sampleCount]));
    }
  });

  it("ranks by NEW errors introduced (not total), then engine predicted load, then id", () => {
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1]!, b = list[i]!;
      assert.ok(a.newErrors.length <= b.newErrors.length, "new-error count never decreases");
      if (a.newErrors.length === b.newErrors.length && a.predictedLoad !== null && b.predictedLoad !== null) assert.ok(a.predictedLoad <= b.predictedLoad);
    }
    // Ranking ignores pre-existing errors: a layout with an unrelated error ranks the same way.
    const broken = applyEdit(doc.layout, { kind: "setAvailableMinutes", wsId: doc.layout.workstations.find((w) => w.id !== ws.id)!.id, minutes: -1 });
    assert.ok(broken.ok);
    if (broken.ok) {
      const bdoc = { ...doc, layout: broken.layout };
      const ranked = evaluateCandidates(bdoc, evaluateDocument(bdoc), ws.id, "ws");
      assert.deepEqual(ranked.map((c) => c.newErrors.length), list.map((c) => c.newErrors.length));
    }
    const synthetic = rankCandidates([
      { ...list[0]!, operator: { ...list[0]!.operator, id: "B" }, newErrors: [], predictedLoad: null },
      { ...list[0]!, operator: { ...list[0]!.operator, id: "A" }, newErrors: [{} as never], predictedLoad: 0.1 },
      { ...list[0]!, operator: { ...list[0]!.operator, id: "C" }, newErrors: [], predictedLoad: 0.2 },
    ] as Candidate[]);
    assert.deepEqual(synthetic.map((c) => c.operator.id), ["C", "B", "A"]);
  });

  it("absent operators: the engine reports them (OPERATOR_UNAVAILABLE); hidden by default with a count (F2); filtering never changes the document", () => {
    const absent = list.filter((c) => !c.operator.present);
    assert.ok(absent.length > 0);
    for (const c of absent) assert.ok(c.newErrors.some((w) => w.code === "OPERATOR_UNAVAILABLE"), c.operator.id);
    const before = JSON.stringify(doc);
    const f = filterCandidates(list, "", true);
    assert.equal(f.hiddenAbsent, absent.filter((c) => !c.isCurrent).length);
    assert.ok(f.shown.every((c) => c.operator.present || c.isCurrent));
    assert.equal(filterCandidates(list, "", false).hiddenAbsent, 0);
    assert.ok(filterCandidates(list, list[3]!.operator.id, false).shown.some((c) => c.operator.id === list[3]!.operator.id));
    assert.equal(JSON.stringify(doc), before);
  });

  it("an operator already used elsewhere is flagged by the engine (DUPLICATE_OPERATOR) but allowed", () => {
    const other = doc.layout.workstations.find((w) => w.id !== ws.id && w.operator !== "")!;
    const c = list.find((x) => x.operator.id === other.operator)!;
    assert.ok(c.newErrors.some((w) => w.code === "DUPLICATE_OPERATOR"));
    assert.equal(c.refused, null);
  });
});

describe("Phase 4d-4 — group scope (D10, safeguard 2)", () => {
  it("whole group = one batch over the members (one undo step); this WS only → engine mismatch warning", () => {
    const doc = mergedFeasible();
    const [a, b] = mergedMembers(doc.layout, [...doc.layout.workstations].sort((x, y) => x.no - y.no)[0]!.id)!;
    assert.deepEqual(scopeTargets(doc.layout, a!.id, "group").map((w) => w.id), [a!.id, b!.id]);
    assert.deepEqual(scopeTargets(doc.layout, a!.id, "ws").map((w) => w.id), [a!.id]);
    const e = evaluateDocument(doc);
    const op = doc.context.operators.find((o) => o.present && o.id !== a!.operator && o.id !== b!.operator)!;
    const group = evaluateCandidates(doc, e, a!.id, "group").find((c) => c.operator.id === op.id)!;
    assert.equal(group.edit.kind, "batch");
    const s = apply(initEditor(doc), edit(group.edit));
    assert.equal(s.past.length, 1);
    assert.deepEqual(s.doc.layout.workstations.filter((w) => [a!.id, b!.id].includes(w.id)).map((w) => w.operator), [op.id, op.id]);
    assert.deepStrictEqual(apply(s, { type: "undo" }).doc, doc);
    const single = evaluateCandidates(doc, e, a!.id, "ws").find((c) => c.operator.id === op.id)!;
    assert.ok(single.newWarnings.some((w) => w.code === "MERGED_OPERATOR_MISMATCH"));
    // The merged unit's predicted load is the engine's unit value.
    const r = applyEdit(doc.layout, group.edit);
    assert.ok(r.ok);
    if (r.ok) assert.equal(group.predictedLoad, evaluateDocument({ ...doc, layout: r.layout }).metrics.units.find((u) => u.wsNos.includes(a!.no))!.predictedLoad);
  });
  it("remove operator, and unknown operators from imported data are reported", () => {
    const doc = allFeaturesDoc();
    const targets = scopeTargets(doc.layout, "ws-3", "ws");
    assert.deepEqual(unknownOperators(doc, targets), ["E003"]);
    assert.deepEqual(assignOperatorEdit(targets, ""), { kind: "setOperator", wsId: "ws-3", operator: "" });
  });
});

describe("Phase 4d-4 — merge / unmerge (D9, safeguard 3)", () => {
  it("preview shows members, current Av total and operators, and the engine's new findings; merging changes neither", () => {
    const doc = feasibleDoc();
    const e = evaluateDocument(doc);
    const [a, b] = unmergedWorkstations(doc.layout);
    const p = mergePreview(doc, e, [a!.id, b!.id]);
    assert.ok(p.ok);
    if (!p.ok) return;
    assert.equal(p.value.avTotal, a!.avMin + b!.avMin);
    assert.ok(p.value.trial.ok && p.value.trial.newWarnings.some((w) => w.code === "MERGED_AV_NOT_60"), "120 minutes → engine warning shown, not corrected");
    const s = apply(initEditor(doc), edit(p.value.edit));
    const pick = (d: LayoutDocument) => d.layout.workstations.map((w) => [w.id, w.avMin, w.operator, w.assignOps.map((r) => r.seq)]);
    assert.deepEqual(pick(s.doc), pick(doc), "Av, operators and assignments preserved");
    const un = apply(s, edit({ kind: "unmergeWorkstations", wsId: a!.id }));
    assert.deepEqual(pick(un.doc), pick(doc));
    assert.deepStrictEqual(apply(s, { type: "undo" }).doc, doc);
    assert.equal(mergePreview(doc, e, [a!.id]).ok, false, "< 2 refused by the edit");
  });
  it("already-merged workstations are not offered and a merge with one is refused", () => {
    const doc = allFeaturesDoc();
    assert.deepEqual(unmergedWorkstations(doc.layout).map((w) => w.no), [1, 2, 3, 4, 5, 8]);
    assert.equal(mergePreview(doc, evaluateDocument(doc), ["ws-6", "ws-1"]).ok, false);
  });
});

describe("Phase 4d-4 — Split Av (D9, F7, safeguard 4)", () => {
  it("uses the engine helper on Σ OB SMV of assigned ops; exact values; Σ = 60 within tolerance; one undo step; nothing before apply", () => {
    const doc = allFeaturesDoc(); // WS6 (seq 6, 0.2) + WS7 (seq 7, 0.2), Av 30/30
    const shifted = applyEdit(doc.layout, { kind: "assignOperation", seq: 1, wsId: "ws-6" }); // WS6: 0.2 + 0.3
    assert.ok(shifted.ok);
    if (!shifted.ok) return;
    const d2 = { ...doc, layout: shifted.layout };
    const e = evaluateDocument(d2);
    const before = JSON.stringify(d2);
    const p = splitAvProposal(d2, e, "ws-7");
    assert.ok(p.ok);
    if (!p.ok) return;
    assert.equal(JSON.stringify(d2), before, "proposal does not mutate");
    assert.deepEqual(p.value.members.map((m) => m.assignedSmv), [memberAssignedSmv(d2.layout, d2.layout.workstations[5]!), memberAssignedSmv(d2.layout, d2.layout.workstations[6]!)]);
    assert.deepEqual(p.value.members.map((m) => m.proposed), splitMergedAvailableMinutes([0.5, 0.2], 60));
    assert.deepEqual(p.value.members.map((m) => m.current), [30, 30]);
    const s = apply(initEditor(d2), edit(p.value.edit!));
    assert.equal(s.past.length, 1);
    const av = s.doc.layout.workstations.filter((w) => ["ws-6", "ws-7"].includes(w.id)).map((w) => w.avMin);
    assert.deepEqual(av, splitMergedAvailableMinutes([0.5, 0.2], 60), "stored exactly, no rounding");
    assert.ok(Math.abs(av[0]! + av[1]! - 60) <= EPSILON);
    assert.equal(evaluateDocument(s.doc).metrics.warnings.some((w) => w.code === "MERGED_AV_NOT_60"), false);
    assert.deepStrictEqual(apply(s, { type: "undo" }).doc, d2);
  });
  it("equal split when no member has SMV; nothing to do when already split; refused when not merged", () => {
    const doc = allFeaturesDoc();
    const e = evaluateDocument(doc);
    const p = splitAvProposal(doc, e, "ws-6");
    assert.ok(p.ok && p.value.edit === null, "0.2 / 0.2 at 30 / 30 is already the split");
    const emptied = applyEdit(doc.layout, { kind: "batch", label: "t", edits: [{ kind: "unassignOperation", seq: 6, wsId: "ws-6" }, { kind: "unassignOperation", seq: 7, wsId: "ws-7" }, { kind: "setAvailableMinutes", wsId: "ws-6", minutes: 45 }] });
    assert.ok(emptied.ok);
    if (emptied.ok) {
      const q = splitAvProposal({ ...doc, layout: emptied.layout }, e, "ws-6");
      assert.ok(q.ok && q.value.equalSplit);
      assert.deepEqual(q.ok && q.value.members.map((m) => m.proposed), [30, 30]);
    }
    assert.equal(splitAvProposal(doc, e, "ws-1").ok, false);
  });
});

describe("Phase 4d-4 — groups with part (F6, safeguard 5)", () => {
  it("part options come from the chosen operations' OB parts; the part is stored as PartInfo; none → no key", () => {
    const doc = allFeaturesDoc();
    assert.deepEqual(groupPartOptions(doc.layout, [1, 2]), [{ id: 1, partName: "Front" }, { id: 2, partName: "Assembly" }]);
    assert.deepEqual(groupPartOptions(doc.layout, [4, 3]), []);
    const base = applyEdit(doc.layout, { kind: "assignOperation", seq: 2, wsId: "ws-1" });
    assert.ok(base.ok);
    if (!base.ok) return;
    const withPart = applyEdit(base.layout, { kind: "groupOperations", wsId: "ws-1", section: "assign", seqs: [1, 2], groupName: "  Front set ", part: { id: 1, partName: "Front" } });
    assert.ok(withPart.ok);
    if (withPart.ok) assert.deepEqual(withPart.layout.workstations[0]!.groups.assign, [{ gid: "g-1", seqs: [1, 2], groupName: "  Front set ", part: { id: 1, partName: "Front" } }]);
    const none = applyEdit(base.layout, { kind: "groupOperations", wsId: "ws-1", section: "assign", seqs: [1, 2] });
    assert.ok(none.ok);
    if (none.ok) assert.equal("part" in none.layout.workstations[0]!.groups.assign[0]!, false);
    const e0 = evaluateDocument({ ...doc, layout: base.layout });
    const e1 = evaluateDocument({ ...doc, layout: (withPart as { layout: LayoutDocument["layout"] }).layout });
    assert.deepStrictEqual(e1.metrics.kpis, e0.metrics.kpis, "groups do not change calculations");
  });
});
