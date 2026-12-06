// Placement rules — nidle-react NewLineLayout parity for adding assigned / support operations.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyEdit, type LayoutEdit } from "../../layoutEdits.ts";
import { listEdits } from "../../board/boardEdits.ts";
import { applyPlacementRules, checkPlacement, machineTypeLocked } from "../../board/placementRules.ts";
import { BASE_SETTINGS, op, ref, ws } from "../lineBalancingFixtures.ts";
import type { LayoutInput } from "../../../../types/pre-production/lineBalancing.types.ts";

const HELPERS = ["HELPER", "IRON"];

/** WS1 OVL (op1), WS2 SNLS (op2, supports op1), WS3 empty, WS4 HELPER (op4). */
function layout(): LayoutInput {
  return {
    ob: [op(1, "Shoulder Join", "OVL", 0.3), op(2, "Label Attach", "SNLS", 0.1), op(3, "Care Label", "SNLS", 0.15), op(4, "Trim Threads", "HELPER", 0.2), op(5, "Press", "IRON", 0.2)],
    workstations: [
      ws(1, { assign: [ref(1)], mcType: "OVL" }),
      ws(2, { assign: [ref(2)], support: [ref(1)], mcType: "SNLS" }),
      ws(3),
      ws(4, { assign: [ref(4)], mcType: "HELPER" }),
    ],
    settings: { ...BASE_SETTINGS },
  } as LayoutInput;
}

const wsNo = (l: LayoutInput, no: number) => l.workstations.find((w) => w.no === no)!;
const guard = (l: LayoutInput, e: LayoutEdit) => applyPlacementRules(l, e, HELPERS);
const refused = (r: ReturnType<typeof guard>, pattern: RegExp) => {
  assert.equal(r.ok, false);
  if (!r.ok) assert.match(r.reason, pattern);
};

describe("placement rules (nidle-react parity)", () => {
  it("R1: an operation supported on a WS cannot be assigned there, and the reverse", () => {
    const l = layout();
    refused(guard(l, { kind: "assignOperation", seq: 1, wsId: "ws-2" }), /already supported on WS2\. Cannot assign/);
    refused(guard(l, { kind: "moveOperation", seq: 1, fromWsId: "ws-1", toWsId: "ws-2" }), /already supported on WS2/);
    refused(guard(l, { kind: "addSupport", seq: 2, wsId: "ws-2", supportMin: 0, supportPcs: 0 }), /already assigned on WS2\. Cannot support/);
  });

  it("R2: a machine operation cannot join a WS with another machine (assign and support)", () => {
    const l = layout();
    refused(guard(l, { kind: "assignOperation", seq: 3, wsId: "ws-1" }), /M\/C mismatch: WS1 is OVL, operation 3 needs SNLS/);
    refused(guard(l, { kind: "addSupport", seq: 3, wsId: "ws-1", supportMin: 0, supportPcs: 0 }), /M\/C mismatch/);
    // A helper WS is still a typed machine: a machine op cannot join it (v3 compares the WS machine).
    refused(guard(l, { kind: "assignOperation", seq: 3, wsId: "ws-4" }), /WS4 is HELPER/);
  });

  it("R2: FREE / helper operations may join any WS; matching machines are allowed", () => {
    const l = layout();
    assert.ok(guard(l, { kind: "assignOperation", seq: 4, wsId: "ws-1" }).ok);
    assert.ok(guard(l, { kind: "assignOperation", seq: 5, wsId: "ws-2" }).ok);
    assert.ok(guard(l, { kind: "assignOperation", seq: 3, wsId: "ws-2" }).ok);
    assert.ok(guard(l, { kind: "addSupport", seq: 3, wsId: "ws-2", supportMin: 0, supportPcs: 0 }).ok);
  });

  it("R2: a WS with no machine type uses the machine its assigned operations imply (as the engine does)", () => {
    const l = layout();
    l.workstations[2] = ws(3, { assign: [ref(4), ref(2)] });
    assert.equal(checkPlacement(l, wsNo(l, 3), 1, "assign", HELPERS).ok, false);
    assert.equal(checkPlacement(l, wsNo(l, 3), 3, "assign", HELPERS).ok, true);
  });

  it("R3: assigning to a WS with no machine type sets it from the operation, as one batch", () => {
    const l = layout();
    const g = guard(l, { kind: "assignOperation", seq: 3, wsId: "ws-3" });
    assert.ok(g.ok);
    if (!g.ok) return;
    assert.equal(g.edit.kind, "batch");
    const r = applyEdit(l, g.edit);
    assert.ok(r.ok);
    if (r.ok) assert.equal(wsNo(r.layout, 3).mcType, "SNLS");
    // Already typed: the edit is passed through untouched.
    const same: LayoutEdit = { kind: "assignOperation", seq: 3, wsId: "ws-2" };
    const g2 = guard(l, same);
    assert.ok(g2.ok && g2.edit === same);
  });

  it("R3 + R2 in one batch: the fill from the first operation is checked by the next", () => {
    const l = layout();
    const batch: LayoutEdit = { kind: "batch", label: "two", edits: [{ kind: "assignOperation", seq: 3, wsId: "ws-3" }, { kind: "assignOperation", seq: 1, wsId: "ws-3" }] };
    refused(guard(l, batch), /WS3 is SNLS, operation 1 needs OVL/);
  });

  it("typed lists are judged step by step and refused as a whole", () => {
    const l = layout();
    // op1: ASN "1" → "3": unassign WS1, assign WS3 (empty → filled OVL).
    const ok = listEdits(l, 1, "assign", "3");
    assert.ok(ok.ok && ok.edit);
    if (ok.ok && ok.edit) assert.ok(guard(l, ok.edit).ok);
    // op1: ASN "1, 2" refused: WS2 supports op1.
    const bad = listEdits(l, 1, "assign", "1, 2");
    assert.ok(bad.ok && bad.edit);
    if (bad.ok && bad.edit) refused(guard(l, bad.edit), /already supported on WS2/);
    // op1: Sup "2" → "" then ASN "2" would be fine; Sup "1" refused (assigned on WS1).
    const sup = listEdits(l, 1, "support", "2, 1");
    assert.ok(sup.ok && sup.edit);
    if (sup.ok && sup.edit) refused(guard(l, sup.edit), /already assigned on WS1/);
  });

  it("R4: the machine type is locked while a non-helper WS holds operations", () => {
    const l = layout();
    assert.equal(machineTypeLocked(wsNo(l, 1), HELPERS), true);
    assert.equal(machineTypeLocked(wsNo(l, 3), HELPERS), false);
    assert.equal(machineTypeLocked(wsNo(l, 4), HELPERS), false);
    refused(guard(l, { kind: "setMachineType", wsId: "ws-1", mcType: "SNLS" }), /locked/);
    assert.ok(guard(l, { kind: "setMachineType", wsId: "ws-1", mcType: "ovl" }).ok);
    assert.ok(guard(l, { kind: "setMachineType", wsId: "ws-4", mcType: "SNLS" }).ok);
    assert.ok(guard(l, { kind: "setMachineType", wsId: "ws-3", mcType: "FL" }).ok);
  });

  it("edits the rules do not cover, and refusals of the edit itself, pass through unchanged", () => {
    const l = layout();
    const un: LayoutEdit = { kind: "unassignOperation", seq: 1, wsId: "ws-1" };
    const g = guard(l, un);
    assert.ok(g.ok && g.edit === un);
    const dup: LayoutEdit = { kind: "assignOperation", seq: 1, wsId: "ws-1" };
    const g2 = guard(l, dup);
    assert.ok(g2.ok && g2.edit === dup);
    assert.equal(applyEdit(l, dup).ok, false);
  });
});
