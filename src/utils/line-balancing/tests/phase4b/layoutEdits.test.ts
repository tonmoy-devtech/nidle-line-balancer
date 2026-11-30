// Phase 4b — pure layout edits (G1–G3) and the D9 Manual SMV effects.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit, sectionManualSmv, type EditEffect, type EditResult, type LayoutEdit } from "../../layoutEdits.ts";
import { evaluateLayout } from "../../layoutEvaluation.ts";
import { layoutInputSchema } from "../../../../schemas/line-balancing/layoutDocument.schema.ts";
import { findNonJsonValues } from "../../../../schemas/line-balancing/layoutDocument.schema.ts";
import { allFeaturesLayout, deepFreeze } from "./phase4bFixtures.ts";
import type { LayoutInput, Workstation } from "../../../../types/pre-production/lineBalancing.types.ts";

const ws = (l: LayoutInput, id: string): Workstation => {
  const w = l.workstations.find((x) => x.id === id);
  if (!w) throw new Error(`no ${id}`);
  return w;
};

/** G1 contract for one successful edit; returns the result for edit-specific checks. */
function run(edit: LayoutEdit, base: LayoutInput = allFeaturesLayout()): Extract<EditResult, { ok: true }> {
  const input = deepFreeze(structuredClone(base));
  const snapshot = JSON.stringify(input);
  const result = applyEdit(input, edit);
  assert.equal(result.ok, true, result.ok ? "" : `${edit.kind}: ${result.reason}`);
  if (!result.ok) throw new Error("unreachable");
  assert.equal(JSON.stringify(input), snapshot, `${edit.kind}: input unchanged`);
  const parsed = layoutInputSchema.safeParse(result.layout);
  assert.equal(parsed.success, true, `${edit.kind}: output matches the schema`);
  assert.deepEqual(findNonJsonValues(result.layout), [], `${edit.kind}: output is storable`);
  assert.doesNotThrow(() => evaluateLayout(result.layout), `${edit.kind}: engine runs`);
  return result;
}

function refuse(edit: LayoutEdit, code: string, base: LayoutInput = allFeaturesLayout()) {
  const input = deepFreeze(structuredClone(base));
  const result = applyEdit(input, edit);
  assert.equal(result.ok, false, `${edit.kind} should be refused`);
  if (!result.ok) {
    assert.equal(result.code, code, `${edit.kind}: ${result.reason}`);
    assert.ok(result.reason.length > 0);
  }
}

const notes = (effects: EditEffect[]) => effects.filter((e) => e.kind === "note").map((e) => e.message).join(" | ");

describe("Phase 4b — G1 every edit: pure, exact, engine-valid", () => {
  it("assignOperation adds a ref; a second WS makes a split (listed)", () => {
    const r = run({ kind: "assignOperation", seq: 1, wsId: "ws-2" });
    assert.deepEqual(ws(r.layout, "ws-2").assignOps.map((x) => x.seq), [2, 1]);
    assert.deepEqual(ws(r.layout, "ws-2").assignOps[1], { seq: 1, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 });
    assert.match(notes(r.effects), /Operation 1 is now split across WS1, WS2/);
  });

  it("unassignOperation removes the ref and reports an operation left unassigned", () => {
    const r = run({ kind: "unassignOperation", seq: 1, wsId: "ws-1" });
    assert.deepEqual(ws(r.layout, "ws-1").assignOps, []);
    assert.match(notes(r.effects), /Operation 1 is now unassigned/);
    assert.equal(evaluateLayout(r.layout).metrics.kpis.unassignedOperationCount, 1);
  });

  it("moveOperation keeps the ref's own fields and lands in the target", () => {
    const r = run({ kind: "moveOperation", seq: 1, fromWsId: "ws-1", toWsId: "ws-6" });
    assert.deepEqual(ws(r.layout, "ws-1").assignOps, []);
    assert.deepEqual(ws(r.layout, "ws-6").assignOps.at(-1), { seq: 1, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0, part: { id: 1, partName: "Front" } });
  });

  it("support edits store exactly the typed values", () => {
    const add = run({ kind: "addSupport", seq: 2, wsId: "ws-1", supportMin: 7.25, supportPcs: 13 });
    assert.deepEqual(ws(add.layout, "ws-1").supportOps, [{ seq: 2, manualSmv: 0, groupId: null, supportPcs: 13, supportMin: 7.25 }]);
    const rm = run({ kind: "removeSupport", seq: 5, wsId: "ws-4" });
    assert.deepEqual(ws(rm.layout, "ws-4").supportOps, []);
    const min = run({ kind: "setSupportMinutes", seq: 5, wsId: "ws-4", minutes: 999 });
    assert.equal(ws(min.layout, "ws-4").supportOps[0]?.supportMin, 999, "out of range is stored as typed");
    const pcs = run({ kind: "setSupportPieces", seq: 5, wsId: "ws-4", pieces: 0.5 });
    assert.equal(ws(pcs.layout, "ws-4").supportOps[0]?.supportPcs, 0.5);
    const sup = run({ kind: "setWorkstationSupportMinutes", wsId: "ws-1", minutes: 75 });
    assert.equal(ws(sup.layout, "ws-1").supMin, 75);
  });

  it("Av / assigned minutes are never clamped; the engine reports violations", () => {
    const av = run({ kind: "setAvailableMinutes", wsId: "ws-1", minutes: 61.5 });
    assert.equal(ws(av.layout, "ws-1").avMin, 61.5);
    const neg = run({ kind: "setAvailableMinutes", wsId: "ws-1", minutes: -5 });
    assert.equal(ws(neg.layout, "ws-1").avMin, -5);
    assert.equal(evaluateLayout(neg.layout).feasible, false);
    const am = run({ kind: "setAssignedMinutes", wsId: "ws-1", minutes: 80 });
    assert.equal(ws(am.layout, "ws-1").assignMin, 80);
    assert.ok(evaluateLayout(am.layout).metrics.minuteViolations.some((v) => v.wsNo === 1 && v.assignedMinutes === 80));
    const cleared = run({ kind: "setAssignedMinutes", wsId: "ws-3", minutes: null });
    assert.equal(ws(cleared.layout, "ws-3").assignMin, null);
  });

  it("setManualSmv writes one section value to every ref (Q1)", () => {
    const r = run({ kind: "setManualSmv", wsId: "ws-5", section: "assign", value: 0.22 });
    assert.deepEqual(ws(r.layout, "ws-5").assignOps.map((x) => x.manualSmv), [0.22, 0.22]);
    assert.equal(r.effects[0]?.kind, "manualSmvSet");
    if (r.effects[0]?.kind === "manualSmvSet") assert.equal(r.effects[0].previousValue, 0.2);
    const zero = run({ kind: "setManualSmv", wsId: "ws-5", section: "assign", value: 0 });
    assert.deepEqual(sectionManualSmv(ws(zero.layout, "ws-5").assignOps), { state: "none" });
  });

  it("operator, machine type and device are stored as given", () => {
    assert.equal(ws(run({ kind: "setOperator", wsId: "ws-4", operator: "E010" }).layout, "ws-4").operator, "E010");
    assert.equal(ws(run({ kind: "setOperator", wsId: "ws-1", operator: "" }).layout, "ws-1").operator, "");
    assert.equal(ws(run({ kind: "setMachineType", wsId: "ws-1", mcType: "FL" }).layout, "ws-1").mcType, "FL");
    assert.equal(ws(run({ kind: "setDevice", wsId: "ws-1", deviceId: "D-99" }).layout, "ws-1").deviceId, "D-99");
  });

  it("addWorkstation uses the next free number and id and renumbers nothing", () => {
    const r = run({ kind: "addWorkstation", mcType: "SNLS" });
    const added = r.layout.workstations.at(-1)!;
    assert.deepEqual(added, { id: "ws-9", no: 9, mcType: "SNLS", operator: "", deviceId: "", avMin: 60, supMin: 0, assignOps: [], supportOps: [], groups: { assign: [], support: [] } });
    assert.deepEqual(r.layout.workstations.slice(0, -1).map((w) => w.no), [1, 2, 3, 4, 5, 6, 7, 8]);
    const empty = run({ kind: "addWorkstation" }, { ...allFeaturesLayout(), workstations: [] });
    assert.equal(empty.layout.workstations[0]?.no, 1);
  });

  it("G3 removeWorkstation lists every cascade (unassigned ops, lost support)", () => {
    const support = run({ kind: "removeWorkstation", wsId: "ws-4" });
    assert.match(notes(support.effects), /operation 3 unassigned/);
    assert.match(notes(support.effects), /support WS4 gave to operation 5/);
  });

  it("removeWorkstation refuses a merged workstation and changes nothing", () => {
    const layout = allFeaturesLayout();
    const before = JSON.stringify(layout);
    for (const wsId of ["ws-6", "ws-7"]) {
      const r = applyEdit(layout, { kind: "removeWorkstation", wsId });
      assert.equal(r.ok, false);
      if (!r.ok) {
        assert.equal(r.code, "WORKSTATION_MERGED");
        assert.match(r.reason, /merged with WS[67].*Unmerge it first/);
      }
    }
    assert.equal(JSON.stringify(layout), before);
    const unmerged = run({ kind: "unmergeWorkstations", wsId: "ws-6" });
    const removed = run({ kind: "removeWorkstation", wsId: "ws-6" }, unmerged.layout);
    assert.equal(removed.layout.workstations.some((w) => w.id === "ws-6"), false);
  });

  it("G3 renumberWorkstations needs every id once and updates merged groups (listed)", () => {
    const order = ["ws-7", "ws-6", "ws-1", "ws-2", "ws-3", "ws-4", "ws-5", "ws-8"];
    const r = run({ kind: "renumberWorkstations", order });
    assert.deepEqual(r.layout.workstations.map((w) => `${w.id}:${w.no}`), order.map((id, i) => `${id}:${i + 1}`));
    assert.deepEqual(r.layout.mergeConfigs, [{ id: 12, wsIds: [2, 1] }]);
    assert.match(notes(r.effects), /Merged groups were updated/);
    refuse({ kind: "renumberWorkstations", order: order.slice(1) }, "INVALID_ARGUMENT");
    refuse({ kind: "renumberWorkstations", order: [...order.slice(1), "ws-6"] }, "INVALID_ARGUMENT");
  });

  it("merge / unmerge change only mergeConfigs; Av is never adjusted (listed)", () => {
    const m = run({ kind: "mergeWorkstations", wsIds: ["ws-4", "ws-1"] });
    assert.deepEqual(m.layout.mergeConfigs?.at(-1), { id: null, wsIds: [1, 4] });
    assert.equal(ws(m.layout, "ws-1").avMin, 60);
    assert.match(notes(m.effects), /Available minutes were not changed; they total 120/);
    const u = run({ kind: "unmergeWorkstations", wsId: "ws-7" });
    assert.deepEqual(u.layout.mergeConfigs, []);
    assert.equal(ws(u.layout, "ws-7").avMin, 30);
  });

  it("group / ungroup keep refs and groups consistent", () => {
    const base = run({ kind: "assignOperation", seq: 1, wsId: "ws-6" }).layout;
    const g = run({ kind: "groupOperations", wsId: "ws-6", section: "assign", seqs: [6, 1], groupName: "Prep" }, base);
    assert.deepEqual(ws(g.layout, "ws-6").groups.assign, [{ gid: "g-1", seqs: [6, 1], groupName: "Prep" }]);
    assert.deepEqual(ws(g.layout, "ws-6").assignOps.map((r) => r.groupId), ["g-1", "g-1"]);
    const noName = run({ kind: "groupOperations", wsId: "ws-6", section: "assign", seqs: [6, 1] }, base);
    assert.equal("groupName" in (ws(noName.layout, "ws-6").groups.assign[0] ?? {}), false, "no undefined groupName key");
    const u = run({ kind: "ungroupOperations", wsId: "ws-5", section: "assign", gid: "g-1" });
    assert.deepEqual(ws(u.layout, "ws-5").groups.assign, []);
    assert.deepEqual(ws(u.layout, "ws-5").assignOps.map((r) => r.groupId), [null, null]);
  });

  it("G3 an op leaving a grouped section leaves its group (listed)", () => {
    const base = run({ kind: "setManualSmv", wsId: "ws-5", section: "assign", value: 0 }).layout;
    const r = run({ kind: "unassignOperation", seq: 4, wsId: "ws-5" }, base);
    assert.deepEqual(ws(r.layout, "ws-5").groups.assign, [{ gid: "g-1", seqs: [5], groupName: "Labels", part: null }]);
    assert.match(notes(r.effects), /left group "Labels" on WS5; the group now holds one operation/);
    const both = run({ kind: "unassignOperation", seq: 5, wsId: "ws-5" }, r.layout);
    assert.deepEqual(ws(both.layout, "ws-5").groups.assign, []);
    assert.match(notes(both.effects), /no operations left and was removed/);
  });

  it("G3 updateSettings stores values exactly; switching support mode keeps both values (listed)", () => {
    const r = run({ kind: "updateSettings", patch: { supportMode: "minutes", targetOutputPerHour: 150, expectedNptPct: 99.5 } });
    assert.deepEqual(r.layout.settings, { ...allFeaturesLayout().settings, supportMode: "minutes", targetOutputPerHour: 150, expectedNptPct: 99.5 });
    assert.match(notes(r.effects), /Both the minutes and the pieces values are kept/);
    assert.deepEqual(ws(r.layout, "ws-4").supportOps[0], { seq: 5, manualSmv: 0, groupId: null, supportPcs: 40, supportMin: 15 });
    const back = run({ kind: "updateSettings", patch: { targetOutputPerHour: null } });
    assert.equal(back.layout.settings.targetOutputPerHour, null);
  });
});

describe("Phase 4b — G2 impossible requests are refused with a code", () => {
  it("every refusal path", () => {
    refuse({ kind: "assignOperation", seq: 1, wsId: "ws-x" }, "UNKNOWN_WORKSTATION");
    refuse({ kind: "assignOperation", seq: 99, wsId: "ws-1" }, "UNKNOWN_OPERATION");
    refuse({ kind: "assignOperation", seq: 1, wsId: "ws-1" }, "ALREADY_IN_SECTION");
    refuse({ kind: "unassignOperation", seq: 2, wsId: "ws-1" }, "NOT_IN_SECTION");
    refuse({ kind: "moveOperation", seq: 1, fromWsId: "ws-1", toWsId: "ws-1" }, "INVALID_ARGUMENT");
    refuse({ kind: "moveOperation", seq: 2, fromWsId: "ws-2", toWsId: "ws-3" }, "ALREADY_IN_SECTION");
    refuse({ kind: "moveOperation", seq: 3, fromWsId: "ws-1", toWsId: "ws-2" }, "NOT_IN_SECTION");
    refuse({ kind: "addSupport", seq: 5, wsId: "ws-4", supportMin: 1, supportPcs: 0 }, "ALREADY_IN_SECTION");
    refuse({ kind: "addSupport", seq: 1, wsId: "ws-2", supportMin: Number.NaN, supportPcs: 0 }, "INVALID_NUMBER");
    refuse({ kind: "setSupportMinutes", seq: 1, wsId: "ws-4", minutes: 1 }, "NOT_IN_SECTION");
    refuse({ kind: "setAvailableMinutes", wsId: "ws-1", minutes: Infinity }, "INVALID_NUMBER");
    refuse({ kind: "setAvailableMinutes", wsId: "ws-1", minutes: -0 }, "INVALID_NUMBER");
    refuse({ kind: "setAssignedMinutes", wsId: "ws-1", minutes: Number.NaN }, "INVALID_NUMBER");
    refuse({ kind: "setManualSmv", wsId: "ws-1", section: "support", value: 0.1 }, "EMPTY_SECTION");
    refuse({ kind: "mergeWorkstations", wsIds: ["ws-1"] }, "INVALID_ARGUMENT");
    refuse({ kind: "mergeWorkstations", wsIds: ["ws-1", "ws-1"] }, "INVALID_ARGUMENT");
    refuse({ kind: "mergeWorkstations", wsIds: ["ws-1", "ws-6"] }, "ALREADY_MERGED");
    refuse({ kind: "unmergeWorkstations", wsId: "ws-1" }, "NOT_MERGED");
    refuse({ kind: "groupOperations", wsId: "ws-5", section: "assign", seqs: [4, 5] }, "ALREADY_GROUPED");
    refuse({ kind: "groupOperations", wsId: "ws-1", section: "assign", seqs: [1, 2] }, "NOT_IN_SECTION");
    refuse({ kind: "ungroupOperations", wsId: "ws-1", section: "assign", gid: "g-9" }, "UNKNOWN_GROUP");
    refuse({ kind: "updateSettings", patch: { plannedMP: Number.NaN } }, "INVALID_NUMBER");
    refuse({ kind: "updateSettings", patch: { supportMode: "hours" as "pcs" } }, "INVALID_ARGUMENT");
    refuse({ kind: "updateSettings", patch: { colour: 1 } as never }, "INVALID_ARGUMENT");
    refuse({ kind: "removeWorkstation", wsId: "nope" }, "UNKNOWN_WORKSTATION");
  });
});

describe("Phase 4b — D9 Manual SMV membership effects", () => {
  it("an op leaving a section with M-SMV keeps the typed value and raises a review effect", () => {
    const r = run({ kind: "moveOperation", seq: 4, fromWsId: "ws-5", toWsId: "ws-1" });
    assert.deepEqual(ws(r.layout, "ws-5").assignOps.map((x) => x.manualSmv), [0.2], "typed value kept");
    assert.equal(ws(r.layout, "ws-1").assignOps.at(-1)?.manualSmv, 0, "the target had no M-SMV");
    const review = r.effects.find((e) => e.kind === "manualSmvMembership");
    assert.deepEqual(review && { ...review, message: "" }, { kind: "manualSmvMembership", wsId: "ws-5", section: "assign", value: 0.2, previousSeqs: [4, 5], currentSeqs: [5], message: "" });
  });

  it("an op entering a section with M-SMV takes the section value (one value per section) and raises a review", () => {
    const r = run({ kind: "assignOperation", seq: 3, wsId: "ws-5" });
    assert.deepEqual(ws(r.layout, "ws-5").assignOps.map((x) => x.manualSmv), [0.2, 0.2, 0.2]);
    assert.deepEqual(sectionManualSmv(ws(r.layout, "ws-5").assignOps), { state: "set", value: 0.2 });
    const review = r.effects.find((e) => e.kind === "manualSmvMembership");
    assert.ok(review && review.kind === "manualSmvMembership");
    if (review?.kind === "manualSmvMembership") assert.deepEqual([review.previousSeqs, review.currentSeqs], [[4, 5], [3, 4, 5]]);
  });

  it("support sections are covered too", () => {
    const r = run({ kind: "removeSupport", seq: 6, wsId: "ws-8" });
    const review = r.effects.find((e) => e.kind === "manualSmvMembership");
    assert.ok(review && review.kind === "manualSmvMembership" && review.section === "support");
    const add = run({ kind: "addSupport", seq: 1, wsId: "ws-8", supportMin: 1, supportPcs: 1 });
    assert.equal(ws(add.layout, "ws-8").supportOps.at(-1)?.manualSmv, 0.3);
  });

  it("a section emptied, or a removed WS, reports that the value no longer applies", () => {
    const one = run({ kind: "unassignOperation", seq: 4, wsId: "ws-5" });
    const empty = run({ kind: "unassignOperation", seq: 5, wsId: "ws-5" }, one.layout);
    assert.equal(empty.effects.some((e) => e.kind === "manualSmvSectionEmptied"), true);
    const removed = run({ kind: "removeWorkstation", wsId: "ws-5" });
    const e = removed.effects.find((x) => x.kind === "manualSmvSectionEmptied");
    assert.ok(e && e.kind === "manualSmvSectionEmptied" && /WS5 was removed/.test(e.message));
  });

  it("edits that do not change membership raise no review", () => {
    for (const edit of [
      { kind: "setAvailableMinutes", wsId: "ws-5", minutes: 55 },
      { kind: "ungroupOperations", wsId: "ws-5", section: "assign", gid: "g-1" },
      { kind: "renumberWorkstations", order: ["ws-5", "ws-1", "ws-2", "ws-3", "ws-4", "ws-6", "ws-7", "ws-8"] },
      { kind: "assignOperation", seq: 1, wsId: "ws-2" },
    ] as LayoutEdit[]) {
      const r = run(edit);
      assert.equal(r.effects.some((x) => x.kind === "manualSmvMembership" || x.kind === "manualSmvSectionEmptied"), false, edit.kind);
    }
  });
});
