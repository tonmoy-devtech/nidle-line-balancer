// Phase 4d-5 — saved-layout AI Suggest (plan §5), apply as one undoable
// replaceLayout (D13/D14, G6/G7), technical details (D1, G3/G4).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { runOptimizerJob } from "../../optimizer/optimizerJob.ts";
import { resolveRules } from "../../optimizer/provisionalRules.ts";
import { applyEdit, type LayoutEdit } from "../../layoutEdits.ts";
import { initEditor, layoutDocumentReducer, type EditorAction, type EditorState } from "../../layoutDocumentReducer.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { deriveWizard, initialWizardState, wizardReducer, type WizardAction, type WizardState } from "../../wizard/wizardState.ts";
import { buildWizardDocument } from "../../wizard/wizardDocument.ts";
import { lineInventory } from "../../../../services/line-balancing/masterData.service.ts";
import { canonicalJson } from "../../../../services/line-balancing/storage/canonicalJson.ts";
import { checkStorable } from "../../../../services/line-balancing/layoutDocument.service.ts";
import { evaluationFingerprint } from "../../../../services/line-balancing/storage/storageSelfTest.ts";
import { techDetailCount, TECH_DETAIL_KEYS } from "../../techDetails.ts";
import {
  applyRefusal,
  applySummary,
  optimizerInputFromDocument,
  optimizerInputKey,
  savedSuggestBlockers,
  workstationsKey,
} from "../../board/savedSuggest.ts";
import { allFeaturesDoc, deepFreeze, feasibleDoc, setup, styleCases } from "../phase4b/phase4bFixtures.ts";
import type { LayoutAlternative } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

const AT = "2026-11-29T12:00:00.000Z";
const run = (s: EditorState, ...actions: EditorAction[]) => actions.reduce((acc, a) => layoutDocumentReducer(deepFreeze(acc), a), s);
const edit = (e: LayoutEdit): EditorAction => ({ type: "edit", edit: e, at: AT });
const replaceWith = (alt: LayoutAlternative): LayoutEdit => ({ kind: "replaceLayout", objective: alt.objective, label: alt.label, layout: alt.layout! });

/**
 * A feasible document plus a DIFFERENT feasible alternative of the same style.
 * `samePlannedMP`: the alternative was computed with the document's planned MP
 * (Min Manpower layouts carry their own planned MP).
 */
function docAndOtherAlternative(samePlannedMP = true): { doc: LayoutDocument; alt: LayoutAlternative } {
  for (const c of styleCases()) {
    for (const doc of c.docs.filter((d) => evaluateDocument(d).feasible)) {
      const alt = c.alternatives.find((a) => a.status === "ok" && a.layout && a.objective !== doc.origin.kind
        && canonicalJson(a.layout.workstations) !== canonicalJson(doc.layout.workstations)
        && (a.layout.settings.plannedMP === doc.layout.settings.plannedMP) === samePlannedMP);
      if (alt) return { doc: structuredClone(doc), alt };
    }
  }
  throw new Error("no style with a suitable pair of feasible alternatives");
}

/** A draft that uses Manual SMV, an operation group, technical details and pieces mode, plus an alternative for it. */
let richCache: { doc: LayoutDocument; alt: LayoutAlternative; msmvWs: string; seqs: number[] } | null = null;
function richDocAndAlternative() {
  if (richCache) return richCache;
  const { doc: base, alt } = docAndOtherAlternative();
  const ws = base.layout.workstations.find((w) => w.assignOps.length >= 2);
  assert.ok(ws, "need a workstation with two operations");
  const seqs = ws.assignOps.map((r) => r.seq);
  const sectionSmv = base.layout.ob.filter((o) => seqs.includes(o.seq)).reduce((n, o) => n + o.smv, 0);
  let state = initEditor(base);
  state = run(state,
    edit({ kind: "setManualSmv", wsId: ws.id, section: "assign", value: Number((sectionSmv * 0.9).toFixed(3)) }),
    edit({ kind: "groupOperations", wsId: ws.id, section: "assign", seqs: seqs.slice(0, 2), groupName: "Pair" }),
    edit({ kind: "setTechDetail", wsId: ws.id, key: "rpm", text: "4500" }),
    edit({ kind: "updateSettings", patch: { supportMode: "pcs" } }),
  );
  assert.equal(state.lastError, null);
  richCache = { doc: { ...state.doc, changeLog: state.doc.changeLog }, alt, msmvWs: ws.id, seqs };
  return richCache;
}

describe("Phase 4d-5 — optimizer input from a saved layout (§5.1)", () => {
  it("every style × alternative: the snapshot is the wizard input's; settings are the document's own", () => {
    for (const c of styleCases()) {
      for (const doc of c.docs) {
        const expected = { ...c.input, settings: { ...doc.layout.settings, supportMode: "minutes" }, rules: resolveRules(c.input.rules) };
        assert.equal(canonicalJson(optimizerInputFromDocument(doc)), canonicalJson(expected), `${doc.name}`);
        // Only Min Manpower layouts carry another planned MP (the optimizer materializes them with their own manpower).
        const { plannedMP: _a, ...docRest } = doc.layout.settings;
        const { plannedMP: _b, ...inputRest } = c.input.settings;
        assert.deepEqual(docRest, inputRest);
        if (doc.layout.settings.plannedMP !== c.input.settings.plannedMP) assert.equal(doc.origin.kind, "minManpower");
      }
    }
  });

  it("every style: the job result from a document with the wizard's settings equals the wizard's (worker-equivalent)", () => {
    for (const c of styleCases()) {
      const doc = c.docs.find((d) => d.layout.settings.plannedMP === c.input.settings.plannedMP);
      assert.ok(doc);
      const fromDoc = optimizerInputFromDocument(doc);
      assert.ok(fromDoc);
      assert.deepStrictEqual(runOptimizerJob(fromDoc).alternatives, c.alternatives);
    }
  });

  it("wizard documents (alternative, manual, with resource overrides) give the wizard's input exactly", () => {
    const style = D.styles[1]!;
    const op = D.operators.find((o) => o.present)!;
    const apply = (s: WizardState, ...a: WizardAction[]) => a.reduce(wizardReducer, s);
    const state = apply(initialWizardState(),
      { type: "setStyle", styleId: style.id, defaultName: "n" },
      { type: "setLine", lineId: "L03", defaultName: "n" },
      { type: "setSetting", field: "plannedMP", text: String(style.ob.length) },
      { type: "setSetting", field: "targetOutputPerHour", text: "" },
      { type: "setAttendance", operatorId: op.id, present: false, masterPresent: true },
      { type: "setMachineCount", mcType: "OVL", text: "20", masterCount: lineInventory(D, "L03").OVL ?? 0 },
    );
    const derived = deriveWizard(D, state);
    assert.ok(derived.input);
    const expected = canonicalJson({ ...derived.input, rules: resolveRules(derived.input.rules) });
    const job = runOptimizerJob(derived.input);
    const sources = [
      ...job.alternatives.filter((a) => a.status === "ok").map((alternative) => ({ kind: "alternative" as const, alternative })),
      { kind: "manual" as const, manualKind: "blank" as const },
      { kind: "manual" as const, manualKind: "onePerWorkstation" as const },
    ];
    for (const source of sources) {
      const r = buildWizardDocument({ dataset: D, state, derived, source, ids: { layoutId: "w", versionId: "w1" }, at: AT });
      assert.ok(r.ok);
      if (!r.ok) continue;
      assert.equal(canonicalJson(optimizerInputFromDocument(r.doc)), expected, `input differs for ${source.kind}`);
    }
    // Explicit stored rules vs the wizard's implicit defaults: identical results.
    const fromDoc = optimizerInputFromDocument((buildWizardDocument({ dataset: D, state, derived, source: sources.at(-1)!, ids: { layoutId: "w", versionId: "w1" }, at: AT }) as { ok: true; doc: LayoutDocument }).doc);
    assert.deepStrictEqual(runOptimizerJob(fromDoc!).alternatives, job.alternatives);
  });

  it("uses the editor's current settings; support mode is minutes (4c D11); the document is never shared", () => {
    const doc = allFeaturesDoc();
    const input = optimizerInputFromDocument(deepFreeze(structuredClone(doc)));
    assert.ok(input);
    assert.deepEqual(input.settings, { ...doc.layout.settings, supportMode: "minutes" });
    assert.deepEqual(input.operators, doc.context.operators);
    assert.notEqual(input.ob, doc.layout.ob);
    input.ob[0]!.smv = 99;
    assert.notEqual(doc.layout.ob[0]!.smv, 99);
  });

  it("§5.3: settings or snapshot changes change the input key; workstation edits do not (G6 uses its own key)", () => {
    const doc = feasibleDoc();
    const key = optimizerInputKey(optimizerInputFromDocument(doc));
    const settings = applyEdit(doc.layout, { kind: "updateSettings", patch: { plannedMP: doc.layout.settings.plannedMP + 1 } });
    assert.ok(settings.ok);
    if (settings.ok) assert.notEqual(optimizerInputKey(optimizerInputFromDocument({ ...doc, layout: settings.layout })), key);
    const ws = doc.layout.workstations[0]!;
    const moved = applyEdit(doc.layout, { kind: "setAvailableMinutes", wsId: ws.id, minutes: 45 });
    assert.ok(moved.ok);
    if (moved.ok) {
      assert.equal(optimizerInputKey(optimizerInputFromDocument({ ...doc, layout: moved.layout })), key);
      assert.notEqual(workstationsKey(moved.layout), workstationsKey(doc.layout));
    }
    const absent = structuredClone(doc);
    absent.context.operators[0]!.present = !absent.context.operators[0]!.present;
    assert.notEqual(optimizerInputKey(optimizerInputFromDocument(absent)), key);
  });
});

describe("Phase 4d-5 — blocks (§5.2, G8)", () => {
  it("a clean document has no blockers", () => {
    assert.deepEqual(savedSuggestBlockers(feasibleDoc()), []);
  });

  it("pending D9 review, rejected settings, no machine inventory, precedence errors", () => {
    const base = feasibleDoc();
    const review = { ...base, manualSmvReviews: [{ wsId: base.layout.workstations[0]!.id, section: "assign" as const, value: 0.2, confirmedSeqs: [1], currentSeqs: [1, 2] }] };
    assert.match(savedSuggestBlockers(review).join(" "), /M-SMV 0.2 was set for operations \[1\]/);
    const fractional = { ...base, layout: { ...base.layout, settings: { ...base.layout.settings, plannedMP: 2.5 } } };
    assert.match(savedSuggestBlockers(fractional).join(" "), /Planned MP 2.5 — Planned MP must be a whole number/);
    const npt = { ...base, layout: { ...base.layout, settings: { ...base.layout.settings, expectedNptPct: 100 } } };
    assert.match(savedSuggestBlockers(npt).join(" "), /Expected NPT 100/);
    const noInventory = { ...base, context: { ...base.context, machineInventory: null } };
    assert.equal(optimizerInputFromDocument(noInventory), null);
    assert.match(savedSuggestBlockers(noInventory).join(" "), /no machine inventory.*not assumed to be unlimited/);
    const ob = base.layout.ob.map((o, i) => (i === 0 ? { ...o, dep: String(base.layout.ob[1]!.seq) } : i === 1 ? { ...o, dep: String(base.layout.ob[0]!.seq) } : o));
    const cyclic = { ...base, layout: { ...base.layout, ob } };
    assert.match(savedSuggestBlockers(cyclic).join(" "), /precedence errors/);
  });
});

describe("Phase 4d-5 — replaceLayout (D13)", () => {
  it("replaces exactly workstations, merges and support mode; everything else is kept; nothing is shared", () => {
    const { doc, alt } = docAndOtherAlternative();
    const before = structuredClone(doc.layout);
    const r = applyEdit(deepFreeze(doc).layout, replaceWith(alt));
    assert.ok(r.ok, r.ok ? "" : r.reason);
    if (!r.ok) return;
    assert.deepStrictEqual(r.layout.workstations, alt.layout!.workstations);
    assert.deepStrictEqual(r.layout.mergeConfigs, alt.layout!.mergeConfigs);
    assert.equal(r.layout.settings.supportMode, "minutes");
    const { supportMode: _a, ...restBefore } = before.settings;
    const { supportMode: _b, ...restAfter } = r.layout.settings;
    assert.deepStrictEqual(restAfter, restBefore);
    assert.deepStrictEqual(r.layout.ob, before.ob);
    assert.deepStrictEqual(r.layout.performance, before.performance);
    assert.deepStrictEqual(r.layout.availableOperatorIds, before.availableOperatorIds);
    assert.notEqual(r.layout.workstations, alt.layout!.workstations);
    assert.notEqual(r.layout.workstations[0], alt.layout!.workstations[0]);
    const applied = r.effects.find((e) => e.kind === "suggestApplied");
    assert.ok(applied && applied.kind === "suggestApplied");
    assert.equal(applied.objective, alt.objective);
    assert.match(applied.message, new RegExp(`Applied AI Suggest "${alt.label}"`));
    // The engine evaluates the applied layout exactly like the alternative.
    assert.equal(evaluationFingerprint(evaluateDocument({ ...doc, layout: r.layout })), evaluationFingerprint(alt.evaluation!));
  });

  it("H1 (manpower policy): every alternative carries the document's Planned MP, so applying never rewrites it", () => {
    // Planned MP is the reference manpower: Minimum Manpower no longer stamps
    // its own N as Planned MP, so no style yields an alternative with another one.
    assert.throws(() => docAndOtherAlternative(false), /no style with a suitable pair/);
    const { doc, alt } = docAndOtherAlternative();
    assert.equal(alt.layout!.settings.plannedMP, doc.layout.settings.plannedMP);
    const r = applyEdit(doc.layout, replaceWith(alt));
    assert.ok(r.ok);
    if (!r.ok) return;
    assert.equal(r.layout.settings.plannedMP, doc.layout.settings.plannedMP);
    assert.doesNotMatch(r.effects.map((e) => e.message).join(" "), /Planned MP set to/);
    assert.equal(evaluationFingerprint(evaluateDocument({ ...doc, layout: r.layout })), evaluationFingerprint(alt.evaluation!));
    const s = applySummary(doc.layout, alt.layout!);
    assert.deepEqual([s.current.plannedMP, s.next.plannedMP], [doc.layout.settings.plannedMP, doc.layout.settings.plannedMP]);
  });

  it("refuses an alternative computed for different operations", () => {
    const { doc, alt } = docAndOtherAlternative();
    const otherOb = { ...alt.layout!, ob: alt.layout!.ob.map((o, i) => (i === 0 ? { ...o, smv: o.smv + 0.01 } : o)) };
    const r = applyEdit(doc.layout, { kind: "replaceLayout", objective: alt.objective, label: alt.label, layout: otherOb });
    assert.equal(!r.ok && r.code, "DIFFERENT_OB");
  });

  it("reports every loss: Manual SMV values (dropped), technical details, groups, pieces mode", () => {
    const { doc, alt, msmvWs } = richDocAndAlternative();
    const r = applyEdit(doc.layout, replaceWith(alt));
    assert.ok(r.ok);
    if (!r.ok) return;
    const dropped = r.effects.filter((e) => e.kind === "manualSmvSectionEmptied");
    assert.deepEqual(dropped.map((e) => (e.kind === "manualSmvSectionEmptied" ? [e.wsId, e.section] : null)), [[msmvWs, "assign"]]);
    const notes = r.effects.filter((e) => e.kind === "note").map((e) => e.message).join(" ");
    assert.match(notes, /Technical details of WS\d+ are not carried over/);
    assert.match(notes, /1 operation group\(s\)/);
    assert.match(notes, /Support mode switched to minutes/);
    const s = applySummary(doc.layout, alt.layout!);
    assert.deepEqual(s.current, {
      workstations: doc.layout.workstations.length,
      merged: (doc.layout.mergeConfigs ?? []).filter((m) => m.wsIds.length > 1).length,
      groups: 1, manualSmv: 1, techDetails: 1, supportMode: "pcs", plannedMP: doc.layout.settings.plannedMP,
    });
    assert.equal(s.next.workstations, alt.layout!.workstations.length);
  });
});

describe("Phase 4d-5 — apply through the editor (D13, D14, G7)", () => {
  it("one undo step restores the complete previous content; redo re-applies; the log has suggestApplied", () => {
    const { doc, alt } = richDocAndAlternative();
    const start = initEditor(doc);
    const applied = run(start, edit(replaceWith(alt)));
    assert.equal(applied.lastError, null);
    assert.equal(applied.past.length, 1);
    const kinds = applied.doc.changeLog.map((e) => e.kind);
    assert.deepEqual(kinds.slice(doc.changeLog.length), ["manualSmvDropped", "suggestApplied"]);
    assert.match(applied.doc.changeLog.at(-1)!.message, new RegExp(alt.label));
    assert.equal(checkStorable(applied.doc).ok, true);
    const undone = run(applied, { type: "undo" });
    assert.deepStrictEqual(undone.doc, doc);
    const redone = run(undone, { type: "redo" });
    assert.deepStrictEqual(redone.doc, applied.doc);
  });

  it("saved: the stored change log holds the suggestApplied entry", () => {
    const { doc: rich, alt } = richDocAndAlternative();
    const doc = { ...rich, revision: 1 };
    const { core } = setup();
    assert.equal(core.create(doc).ok, true);
    const applied = run(initEditor(doc), edit(replaceWith(alt)));
    const saved = core.saveDraft(applied.doc, 1);
    assert.ok(saved.ok && saved.value.status === "saved");
    const got = core.get(doc.versionId);
    assert.ok(got.ok);
    if (got.ok) assert.equal(got.value.doc.changeLog.at(-1)!.kind, "suggestApplied");
  });

  it("G7: refused while a Manual SMV awaits confirmation (also inside a batch); nothing changes", () => {
    const { doc, alt, msmvWs, seqs } = richDocAndAlternative();
    // Moving an operation out of the section that carries the Manual SMV raises a D9 review.
    const raised = run(initEditor(doc), edit({ kind: "unassignOperation", seq: seqs.at(-1)!, wsId: msmvWs }));
    assert.equal(raised.doc.manualSmvReviews.length, 1);
    assert.match(applyRefusal(raised.doc, alt) ?? "", /Confirm or replace/);
    for (const e of [replaceWith(alt), { kind: "batch" as const, label: "x", edits: [replaceWith(alt)] }]) {
      const refused = run(raised, edit(e));
      assert.equal(refused.lastError?.code, "UNRESOLVED_REVIEWS");
      assert.equal(refused.doc, raised.doc);
    }
    const confirmed = run(raised, { type: "confirmManualSmv", wsId: msmvWs, section: "assign", at: AT });
    assert.equal(applyRefusal(confirmed.doc, alt), null);
    assert.equal(run(confirmed, edit(replaceWith(alt))).lastError, null);
  });

  it("an approved version is never changed", () => {
    const { doc, alt } = richDocAndAlternative();
    const approved = { ...doc, status: "approved" as const };
    const r = run(initEditor(approved), edit(replaceWith(alt)));
    assert.equal(r.lastError?.code, "IMMUTABLE");
    assert.equal(r.doc, approved);
  });
});

describe("Phase 4d-5 — technical details (D1, G3, G4)", () => {
  const doc = allFeaturesDoc();
  const ws = doc.layout.workstations[1]!;

  it("stored exactly as typed; one undo step per field; empty removes the field and then the object", () => {
    let s = initEditor(doc);
    s = run(s, edit({ kind: "setTechDetail", wsId: ws.id, key: "needleSize", text: " 14 / 90 " }));
    s = run(s, edit({ kind: "setTechDetail", wsId: ws.id, key: "notes", text: "line 1\nline 2" }));
    const after = s.doc.layout.workstations[1]!;
    assert.deepStrictEqual(after.techDetails, { needleSize: " 14 / 90 ", notes: "line 1\nline 2" });
    assert.equal(techDetailCount(after), 2);
    assert.equal(s.past.length, 2);
    assert.equal(checkStorable(s.doc).ok, true);
    s = run(s, edit({ kind: "setTechDetail", wsId: ws.id, key: "needleSize", text: "" }));
    assert.deepStrictEqual(s.doc.layout.workstations[1]!.techDetails, { notes: "line 1\nline 2" });
    s = run(s, edit({ kind: "setTechDetail", wsId: ws.id, key: "notes", text: "" }));
    assert.equal("techDetails" in s.doc.layout.workstations[1]!, false, "no empty object is left");
    assert.deepStrictEqual(s.doc.layout, doc.layout);
    const undone = run(s, { type: "undo" }, { type: "undo" }, { type: "undo" }, { type: "undo" });
    assert.deepStrictEqual(undone.doc, doc);
  });

  it("refuses unknown keys, non-text values and unknown workstations; never touches other fields", () => {
    const bad = (e: LayoutEdit) => applyEdit(doc.layout, e);
    assert.equal(bad({ kind: "setTechDetail", wsId: ws.id, key: "bobbinThread" as never, text: "x" }).ok, false);
    assert.equal(bad({ kind: "setTechDetail", wsId: ws.id, key: "rpm", text: 4500 as never }).ok, false);
    assert.equal(bad({ kind: "setTechDetail", wsId: "nope", key: "rpm", text: "1" }).ok, false);
    for (const key of TECH_DETAIL_KEYS) {
      const r = applyEdit(deepFreeze(structuredClone(doc.layout)), { kind: "setTechDetail", wsId: ws.id, key, text: "v" });
      assert.ok(r.ok);
      if (!r.ok) continue;
      const { techDetails, ...rest } = r.layout.workstations[1]!;
      assert.deepStrictEqual(techDetails, { [key]: "v" });
      assert.deepStrictEqual(rest, ws);
      assert.equal(evaluationFingerprint(evaluateDocument({ ...doc, layout: r.layout })), evaluationFingerprint(evaluateDocument(doc)));
    }
  });
});
