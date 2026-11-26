// Unit tests for workstation allocation (F2, F7–F11).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { allocateWorkstation, type ValidOperation } from "../workstationAllocation.ts";
import type { SupportMode, Workstation } from "../../../types/pre-production/lineBalancing.types.ts";
import { WarningCollector } from "../lineBalancingValidation.ts";
import { BASE_OB, assertClose, hasWarning, ref, ws } from "./lineBalancingFixtures.ts";

const opIndex = new Map<number, ValidOperation>(BASE_OB.map((o) => [o.seq, { ...o }]));
const knownSeqs = new Set(BASE_OB.map((o) => o.seq));

function run(station: Workstation, mode: SupportMode = "minutes", index = opIndex, known = knownSeqs) {
  const warnings = new WarningCollector();
  const result = allocateWorkstation(station, mode, index, known, warnings);
  const entry = (seq: number, role: "assign" | "support") =>
    result.entries.find((e) => e.seq === seq && e.role === role);
  return { result, warnings: warnings.items, entry };
}

describe("F9 Assigned allocation", () => {
  it("WS5 splits 60 min by SMV: Label 24, Care Label 36", () => {
    const { result, entry, warnings } = run(ws(5, { assign: [ref(4), ref(5)] }));
    assertClose(entry(4, "assign")?.allocatedMinutes, 24);
    assertClose(entry(5, "assign")?.allocatedMinutes, 36);
    assertClose(result.assignCapacity, 60);
    assert.equal(warnings.length, 0);
  });
  it("a single op gets the full capacity", () => {
    const { entry } = run(ws(1, { assign: [ref(1)] }));
    assertClose(entry(1, "assign")?.allocatedMinutes, 60);
  });
  it("F11 rate contribution = allocated ÷ effective SMV (24 / 0.10 = 240)", () => {
    const { entry } = run(ws(5, { assign: [ref(4), ref(5)] }));
    assertClose(entry(4, "assign")?.rate, 240);
    assertClose(entry(5, "assign")?.rate, 240);
  });
});

describe("F7/F8/F10 Support — Minutes mode", () => {
  it("ws.supMin 15 → budget 15, capacity 45, op5 gets all 15 support minutes", () => {
    const { result, entry } = run(ws(4, { assign: [ref(3)], support: [ref(5)], supMin: 15 }));
    assertClose(result.supportBudget, 15);
    assertClose(result.assignCapacity, 45);
    assertClose(entry(3, "assign")?.allocatedMinutes, 45);
    assertClose(entry(5, "support")?.allocatedMinutes, 15);
  });
  it("ws.supMin is shared between support ops by effective SMV (0.10 : 0.15)", () => {
    const { entry } = run(ws(4, { assign: [ref(3)], support: [ref(4), ref(5)], supMin: 20 }));
    assertClose(entry(4, "support")?.allocatedMinutes, 8);
    assertClose(entry(5, "support")?.allocatedMinutes, 12);
  });
  it("supMin 0 + ref.supportMin 15 also reduces capacity (fixes the v3 double count)", () => {
    const { result, entry } = run(ws(4, { assign: [ref(3)], support: [ref(5, { supportMin: 15 })], supMin: 0 }));
    assertClose(result.supportBudget, 15);
    assertClose(result.assignCapacity, 45, "v3 would still give op3 60 min → 75 min total");
    assertClose(entry(3, "assign")?.allocatedMinutes, 45);
    assertClose(entry(5, "support")?.allocatedMinutes, 15);
    const total = result.entries.reduce((s, e) => s + e.allocatedMinutes, 0);
    assertClose(total, 60, "allocated minutes never exceed the operator's 60");
  });
  it("reserved support minutes without a support op are reported as idle", () => {
    const { result, warnings } = run(ws(4, { assign: [ref(3)], supMin: 10 }));
    assertClose(result.assignCapacity, 50);
    assert.ok(hasWarning(warnings, "SUPPORT_MINUTES_UNUSED", { wsNo: 4 }));
  });
  it("support above Av is an error and assign capacity becomes 0", () => {
    const { result, warnings, entry } = run(ws(4, { assign: [ref(3)], support: [ref(5)], supMin: 70 }));
    assertClose(result.assignCapacity, 0);
    assertClose(entry(3, "assign")?.allocatedMinutes, 0);
    assert.ok(hasWarning(warnings, "SUPPORT_EXCEEDS_AVAILABLE", { wsNo: 4 }));
  });
  it("negative supMin is rejected (treated as 0 with a warning)", () => {
    const { result, warnings } = run(ws(4, { assign: [ref(3)], supMin: -5 }));
    assertClose(result.supportBudget, 0);
    assert.ok(hasWarning(warnings, "INVALID_SUPPORT_VALUE", { wsNo: 4 }));
  });
});

describe("F7/F10 Support — PCS mode", () => {
  it("40 pcs × 0.15 = 6 support minutes; capacity 54", () => {
    const { result, entry } = run(ws(4, { assign: [ref(3)], support: [ref(5, { supportPcs: 40 })], supMin: 99 }), "pcs");
    assertClose(result.supportBudget, 6, "PCS mode ignores ws.supMin");
    assertClose(result.assignCapacity, 54);
    assertClose(entry(5, "support")?.allocatedMinutes, 6);
    assertClose(entry(3, "assign")?.allocatedMinutes, 54);
  });
  it("PCS support uses the support section's M-SMV-scaled SMV", () => {
    // Support section: op4 0.10 + op5 0.15, M 0.20 → 0.08 / 0.12
    const station = ws(4, {
      assign: [ref(3)],
      support: [ref(4, { supportPcs: 50, manualSmv: 0.2 }), ref(5, { supportPcs: 50, manualSmv: 0.2 })],
    });
    const { result, entry } = run(station, "pcs");
    assertClose(entry(4, "support")?.allocatedMinutes, 4);
    assertClose(entry(5, "support")?.allocatedMinutes, 6);
    assertClose(result.supportBudget, 10);
  });
});

describe("F2 Section M-SMV inside a workstation", () => {
  it("M 0.20 on WS5 → effective 0.08 / 0.12; minutes still 24 / 36", () => {
    const { result, entry } = run(ws(5, { assign: [ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.2 })] }));
    assertClose(result.assignManualSmv, 0.2);
    assertClose(entry(4, "assign")?.effectiveSmv, 0.08);
    assertClose(entry(5, "assign")?.effectiveSmv, 0.12);
    assertClose(entry(4, "assign")?.allocatedMinutes, 24);
    assertClose(entry(4, "assign")?.rate, 300, "24 / 0.08");
    assert.equal(entry(4, "assign")?.manualSmvApplied, true);
  });
  it("M 0 on every ref = no override", () => {
    const { result, entry } = run(ws(5, { assign: [ref(4), ref(5)] }));
    assert.equal(result.assignManualSmv, null);
    assertClose(entry(4, "assign")?.effectiveSmv, 0.1);
  });
  it("different M values on the refs are rejected (INCONSISTENT_MANUAL_SMV)", () => {
    const { result, warnings, entry } = run(ws(5, { assign: [ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.12 })] }));
    assert.equal(result.assignManualSmv, null);
    assertClose(entry(4, "assign")?.effectiveSmv, 0.1);
    assert.ok(hasWarning(warnings, "INCONSISTENT_MANUAL_SMV", { wsNo: 5 }));
  });
  it("M above the section total is rejected (MANUAL_SMV_EXCEEDS_SECTION)", () => {
    const { result, warnings } = run(ws(5, { assign: [ref(4, { manualSmv: 0.3 }), ref(5, { manualSmv: 0.3 })] }));
    assert.equal(result.assignManualSmv, null);
    assert.ok(hasWarning(warnings, "MANUAL_SMV_EXCEEDS_SECTION", { wsNo: 5 }));
  });
  it("negative M is rejected (INVALID_MANUAL_SMV)", () => {
    const { result, warnings } = run(ws(5, { assign: [ref(4, { manualSmv: -0.2 }), ref(5, { manualSmv: -0.2 })] }));
    assert.equal(result.assignManualSmv, null);
    assert.ok(hasWarning(warnings, "INVALID_MANUAL_SMV", { wsNo: 5 }));
  });
  it("M on a section whose ops have no valid SMV is rejected (ZERO_SECTION_SMV)", () => {
    const index = new Map(opIndex);
    index.delete(4); // op4 exists in the OB but its SMV is invalid
    const { result, warnings } = run(ws(5, { assign: [ref(4, { manualSmv: 0.2 })] }), "minutes", index);
    assert.equal(result.entries.length, 0);
    assert.ok(hasWarning(warnings, "ZERO_SECTION_SMV", { wsNo: 5 }));
  });
});

describe("Reference validation", () => {
  it("unknown op refs are ignored with a warning", () => {
    const { result, warnings } = run(ws(1, { assign: [ref(1), ref(99)] }));
    assert.equal(result.entries.length, 1);
    assert.ok(hasWarning(warnings, "UNKNOWN_OPERATION_REF", { seq: 99 }));
  });
  it("duplicate refs are counted once", () => {
    const { result, warnings, entry } = run(ws(1, { assign: [ref(1), ref(1)] }));
    assert.equal(result.entries.length, 1);
    assertClose(entry(1, "assign")?.allocatedMinutes, 60);
    assert.ok(hasWarning(warnings, "DUPLICATE_OPERATION_REF", { seq: 1 }));
  });
  it("an op both assigned and supported on the same WS is flagged", () => {
    const { warnings } = run(ws(4, { assign: [ref(3)], support: [ref(3)], supMin: 10 }));
    assert.ok(hasWarning(warnings, "ASSIGN_AND_SUPPORT_SAME_WS", { seq: 3 }));
  });
  it("a support-only WS with spare capacity reports idle assign minutes", () => {
    const { warnings } = run(ws(8, { support: [ref(5)], supMin: 20 }));
    assert.ok(hasWarning(warnings, "IDLE_ASSIGN_CAPACITY", { wsNo: 8 }));
  });
  it("Av ≤ 0 or NaN gives no capacity and an error", () => {
    for (const avMin of [0, -10, Number.NaN]) {
      const { result, warnings } = run(ws(1, { assign: [ref(1)], avMin }));
      assertClose(result.assignCapacity, 0);
      assert.ok(hasWarning(warnings, "INVALID_AVAILABLE_MINUTES", { wsNo: 1 }));
    }
  });
  it("Av above 60 is kept but flagged", () => {
    const { result, warnings } = run(ws(1, { assign: [ref(1)], avMin: 75 }));
    assertClose(result.assignCapacity, 75);
    assert.ok(hasWarning(warnings, "AVAILABLE_MINUTES_EXCEED_HOUR", { wsNo: 1 }));
  });
});
