// Mandatory business rule (2026-11-28): Assigned + Support ≤ Available,
// enforced centrally. Covers the required table, decimals, merged WS, PCS mode,
// Av changes, multi-op sections, empty / support-only WS, KPI blocking, and
// the guarantee that user-entered values are never modified.
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeLayoutMetrics } from "../layoutMetrics.ts";
import { checkWorkstationMinutes } from "../lineBalancingValidation.ts";
import type { LayoutInput, LayoutMetrics, MinuteViolationReason } from "../../../types/pre-production/lineBalancing.types.ts";
import { assertClose, baseLayout, hasWarning, op, ref, ws } from "./lineBalancingFixtures.ts";

const wsOf = (m: LayoutMetrics, no: number) => m.workstations.find((w) => w.no === no);
const opOf = (m: LayoutMetrics, seq: number) => m.operations.find((o) => o.seq === seq);

// ── The required table ──────────────────────────────────────────────────────
const TABLE: { available: number; assigned: number; support: number; valid: boolean; excess: number; reasons: MinuteViolationReason[] }[] = [
  { available: 60, assigned: 40, support: 20, valid: true, excess: 0, reasons: [] },
  { available: 60, assigned: 40, support: 25, valid: false, excess: 5, reasons: ["COMBINED_EXCEEDS_AVAILABLE"] },
  { available: 60, assigned: 65, support: 0, valid: false, excess: 5, reasons: ["ASSIGNED_EXCEEDS_AVAILABLE", "COMBINED_EXCEEDS_AVAILABLE"] },
  { available: 60, assigned: 0, support: 65, valid: false, excess: 5, reasons: ["SUPPORT_EXCEEDS_AVAILABLE", "COMBINED_EXCEEDS_AVAILABLE"] },
  { available: 60, assigned: 45, support: 15, valid: true, excess: 0, reasons: [] },
  { available: 60, assigned: 0, support: 60, valid: true, excess: 0, reasons: [] },
  { available: 0, assigned: 0, support: 0, valid: false, excess: 0, reasons: ["NO_AVAILABLE_MINUTES"] },
];

describe("Minute rule — required table (pure check)", () => {
  for (const row of TABLE) {
    it(`Av ${row.available} · Assigned ${row.assigned} · Support ${row.support} → ${row.valid ? "Valid" : "Invalid"}`, () => {
      const check = checkWorkstationMinutes(row.available, row.assigned, row.support);
      assert.equal(check.valid, row.valid);
      assert.deepEqual(check.reasons, row.reasons);
      assertClose(check.excessMinutes, row.excess);
      assertClose(check.totalMinutes, row.assigned + row.support);
    });
  }
  it("negative / NaN assigned minutes are invalid, never treated as 0 silently", () => {
    assert.deepEqual(checkWorkstationMinutes(60, -5, 0).reasons, ["INVALID_ASSIGNED_MINUTES"]);
    assert.deepEqual(checkWorkstationMinutes(60, Number.NaN, 10).reasons, ["INVALID_ASSIGNED_MINUTES"]);
  });
});

/** OB op1 0.30 / op2 0.15. WS1 is the WS under test; WS9 makes sure every op is also produced elsewhere. */
function tableLayout(available: number, assigned: number, support: number): LayoutInput {
  return {
    ob: [op(1, "Shoulder Join", "OVL", 0.3), op(2, "Care Label", "SNLS", 0.15)],
    workstations: [
      ws(1, {
        avMin: available,
        assign: assigned > 0 ? [ref(1)] : [],
        support: support > 0 ? [ref(2)] : [],
        supMin: support,
        operator: "T1",
      }),
      { ...ws(9, { assign: [ref(1), ref(2)], operator: "T9" }) },
    ].map((w) => (w.no === 1 ? { ...w, assignMin: assigned } : w)),
    mergeConfigs: [],
    settings: { ...baseLayout().settings, plannedMP: 2 },
  };
}

describe("Minute rule — required table (full engine, structured errors)", () => {
  for (const row of TABLE) {
    it(`Av ${row.available} · Assigned ${row.assigned} · Support ${row.support} → ${row.valid ? "no violation" : "violation on WS1"}`, () => {
      const m = computeLayoutMetrics(tableLayout(row.available, row.assigned, row.support));
      assert.equal(wsOf(m, 1)?.minuteCheck.valid, row.valid);
      if (row.valid) {
        assert.deepEqual(m.minuteViolations, []);
        return;
      }
      const v = m.minuteViolations.find((x) => x.wsNo === 1);
      assert.ok(v, "structured violation for WS1");
      assert.equal(v.wsId, "ws-1");
      assert.equal(v.unitId, "WS:1");
      assert.equal(v.availableMinutes, row.available, "entered value reported unchanged");
      assert.equal(v.assignedMinutes, row.assigned, "entered value reported unchanged");
      assertClose(v.supportMinutes, row.support);
      assertClose(v.excessMinutes, row.excess);
      assert.deepEqual(v.reasons, row.reasons);
      const errors = m.warnings.filter((w) => w.wsNo === 1 && w.severity === "error");
      assert.ok(errors.length > 0, "error-severity warning with workstation number");
      if (row.excess > 0) assert.ok(errors.some((w) => Math.abs((w.excessMinutes ?? 0) - row.excess) < 1e-9), "excess minutes on the warning");
    });
  }
});

describe("Minute rule — decimal minutes", () => {
  it("40.4 + 19.6 = 60 (float 60.00000000000001) is valid — no false excess", () => {
    const check = checkWorkstationMinutes(60, 40.4, 19.6);
    assert.equal(check.valid, true);
    assert.equal(check.excessMinutes, 0);
  });
  it("40.5 + 19.6 = 60.1 is invalid by 0.1 min", () => {
    const check = checkWorkstationMinutes(60, 40.5, 19.6);
    assert.equal(check.valid, false);
    assertClose(check.excessMinutes, 0.1, "excess", 1e-12);
  });
  it("Av 45.5 with 30.25 + 15.25 is valid and exact", () => {
    const check = checkWorkstationMinutes(45.5, 30.25, 15.25);
    assert.equal(check.valid, true);
    assert.equal(check.idleMinutes, 0);
  });
  it("engine: merged member Av 22.5 with explicit assigned 22.5 is valid", () => {
    const layout = baseLayout();
    layout.workstations[4] = { ...ws(5, { assign: [ref(4)], avMin: 22.5, operator: "OP5" }), assignMin: 22.5 };
    layout.workstations.push(ws(6, { assign: [ref(5)], avMin: 37.5, operator: "OP5" }));
    layout.mergeConfigs = [{ id: null, wsIds: [5, 6] }];
    const m = computeLayoutMetrics(layout);
    assert.deepEqual(m.minuteViolations, []);
  });
});

describe("Minute rule — merged workstations", () => {
  function merged(assignMinWs6: number | null): LayoutMetrics {
    const layout = baseLayout();
    layout.workstations[4] = ws(5, { assign: [ref(4)], avMin: 24, operator: "OP5" });
    layout.workstations.push({ ...ws(6, { assign: [ref(5)], avMin: 36, operator: "OP5" }), assignMin: assignMinWs6 });
    layout.mergeConfigs = [{ id: null, wsIds: [5, 6] }];
    return computeLayoutMetrics(layout);
  }
  it("valid merged group (24 + 36 = 60) has no violation and one position", () => {
    const m = merged(null);
    assert.deepEqual(m.minuteViolations, []);
    assert.equal(m.units.find((u) => u.kind === "merged")?.minuteValid, true);
    assertClose(m.kpis.standardPaceOutput, 200);
  });
  it("one member over its Av (36 + 4 = 40 > 36) invalidates the whole group and both members' ops", () => {
    const m = merged(40);
    const unit = m.units.find((u) => u.kind === "merged");
    assert.equal(unit?.minuteValid, false);
    assert.equal(unit?.load, null);
    const v = m.minuteViolations[0];
    assert.equal(v?.wsNo, 6);
    assert.equal(v?.unitId, "M:5,6");
    assertClose(v?.excessMinutes, 4);
    assert.equal(opOf(m, 4)?.allocationValid, false, "WS5 shares the operator's hour — blocked too");
    assert.equal(opOf(m, 5)?.allocationValid, false);
    assert.equal(m.kpis.standardPaceOutput, null);
  });
});

describe("Minute rule — PCS support mode", () => {
  function pcs(pcsPerHour: number, assignMin: number | null = null): LayoutMetrics {
    const layout = baseLayout();
    layout.settings.supportMode = "pcs";
    layout.workstations[3] = { ...ws(4, { assign: [ref(3)], support: [ref(5, { supportPcs: pcsPerHour })] }), assignMin };
    return computeLayoutMetrics(layout);
  }
  it("40 pcs × 0.15 = 6 support min (derived assigned 54) is valid", () => {
    const m = pcs(40);
    assert.equal(wsOf(m, 4)?.minuteCheck.valid, true);
    assertClose(wsOf(m, 4)?.assignedMinutes, 54);
  });
  it("500 pcs × 0.15 = 75 support min > 60 is invalid by 15 (nidle-react does not check PCS mode)", () => {
    const m = pcs(500);
    const v = m.minuteViolations.find((x) => x.wsNo === 4);
    assertClose(v?.supportMinutes, 75);
    assertClose(v?.excessMinutes, 15);
    assert.deepEqual(v?.reasons, ["SUPPORT_EXCEEDS_AVAILABLE", "COMBINED_EXCEEDS_AVAILABLE"]);
  });
  it("explicit assigned 55 + 6 PCS minutes = 61 is invalid by 1", () => {
    assertClose(pcs(40, 55).minuteViolations[0]?.excessMinutes, 1);
  });
});

describe("Minute rule — Available Minutes changing after allocation", () => {
  const withAv = (avMin: number) => {
    const layout = baseLayout();
    layout.workstations[3] = { ...ws(4, { assign: [ref(3)], support: [ref(5)], supMin: 20, avMin }), assignMin: 40 };
    return computeLayoutMetrics(layout);
  };
  it("40 + 20 at Av 60 is valid", () => assert.deepEqual(withAv(60).minuteViolations, []));
  it("same allocation after Av drops to 50 is invalid by 10 and KPIs are blocked", () => {
    const m = withAv(50);
    assertClose(m.minuteViolations[0]?.excessMinutes, 10);
    assert.equal(m.kpis.standardPaceOutput, null);
  });
  it("after Av rises to 70 it is valid with 10 idle minutes reported", () => {
    const m = withAv(70);
    assert.deepEqual(m.minuteViolations, []);
    assertClose(wsOf(m, 4)?.minuteCheck.idleMinutes, 10);
    assert.ok(hasWarning(m.warnings, "IDLE_ASSIGN_CAPACITY", { wsNo: 4 }));
  });
  it("derived assigned: supMin 15 is valid at Av 60, invalid by 5 at Av 10", () => {
    const at = (avMin: number) => {
      const layout = baseLayout();
      layout.workstations[3] = ws(4, { assign: [ref(3)], support: [ref(5)], supMin: 15, avMin });
      return computeLayoutMetrics(layout);
    };
    assert.deepEqual(at(60).minuteViolations, []);
    assertClose(at(10).minuteViolations[0]?.excessMinutes, 5);
  });
});

describe("Minute rule — multiple operations in one workstation", () => {
  it("explicit 50 assigned on WS5 (0.10 + 0.15) splits 20 / 30; 10 min idle; Σ A.MAN = 4.833", () => {
    const layout = baseLayout();
    layout.workstations[4] = { ...ws(5, { assign: [ref(4), ref(5)] }), assignMin: 50 };
    const m = computeLayoutMetrics(layout);
    assert.deepEqual(m.minuteViolations, []);
    assertClose(wsOf(m, 5)?.entries.find((e) => e.seq === 4)?.allocatedMinutes, 20);
    assertClose(wsOf(m, 5)?.entries.find((e) => e.seq === 5)?.allocatedMinutes, 30);
    assertClose(m.kpis.totalAMan, 5 - 10 / 60);
    assert.ok(hasWarning(m.warnings, "IDLE_ASSIGN_CAPACITY", { wsNo: 5 }));
  });
  it("explicit 70 assigned on WS5 blocks both of its operations", () => {
    const layout = baseLayout();
    layout.workstations[4] = { ...ws(5, { assign: [ref(4), ref(5)] }), assignMin: 70 };
    const m = computeLayoutMetrics(layout);
    assert.equal(opOf(m, 4)?.allocationValid, false);
    assert.equal(opOf(m, 5)?.allocationValid, false);
    assert.equal(m.kpis.invalidAllocationCount, 2);
  });
});

describe("Minute rule — empty and support-only workstations", () => {
  it("an empty WS with Av 60 is valid, inactive and changes nothing", () => {
    const layout = baseLayout();
    layout.workstations.push(ws(6));
    const m = computeLayoutMetrics(layout);
    assert.deepEqual(m.minuteViolations, []);
    assertClose(m.kpis.layoutMP, 5);
    assertClose(m.kpis.standardPaceOutput, 200);
  });
  it("an empty WS with Av 0 is reported but blocks nothing (no allocations)", () => {
    const layout = baseLayout();
    layout.workstations.push(ws(6, { avMin: 0 }));
    const m = computeLayoutMetrics(layout);
    assert.deepEqual(m.minuteViolations[0]?.reasons, ["NO_AVAILABLE_MINUTES"]);
    assertClose(m.kpis.standardPaceOutput, 200);
    assertClose(m.kpis.totalAMan, 5);
  });
  it("a support-only WS giving all 60 minutes is valid", () => {
    const layout = baseLayout();
    layout.workstations.push(ws(6, { support: [ref(2)], supMin: 60 }));
    assert.deepEqual(computeLayoutMetrics(layout).minuteViolations, []);
  });
  it("a support-only WS with explicit assigned 10 + support 60 is invalid by 10", () => {
    const layout = baseLayout();
    layout.workstations.push({ ...ws(6, { support: [ref(2)], supMin: 60 }), assignMin: 10 });
    assertClose(computeLayoutMetrics(layout).minuteViolations[0]?.excessMinutes, 10);
  });
});

describe("Minute rule — dependent KPIs blocked, independent KPIs preserved", () => {
  const layout = baseLayout();
  layout.workstations[3] = { ...ws(4, { assign: [ref(3)], support: [ref(5)], supMin: 25 }), assignMin: 40 }; // 65 > 60
  const m = computeLayoutMetrics(layout);
  const k = m.kpis;

  it("blocks bottleneck, outputs, loss, efficiencies and Σ A.MAN", () => {
    for (const key of ["bottleneckWorkload", "standardPaceOutput", "balancingLoss", "balancingLossPct", "balanceEfficiencyPct",
      "plannedOutput", "plannedLineEfficiencyPct", "predictedBottleneckWorkload", "predictedOutput",
      "predictedLineEfficiencyPct", "totalAMan"] as const) {
      assert.equal(k[key], null, key);
    }
  });
  it("blocks the invalid WS and every op that uses it (op3 assigned, op5 supported)", () => {
    assert.equal(wsOf(m, 4)?.load, null);
    for (const seq of [3, 5]) {
      const o = opOf(m, seq);
      assert.equal(o?.allocationValid, false);
      assert.equal(o?.rate, null);
      assert.equal(o?.workload, null);
      assert.equal(o?.aMan, null);
      assert.equal(o?.manpowerGap, null);
      assert.ok(hasWarning(m.warnings, "INVALID_ALLOCATION", { seq }));
    }
  });
  it("a valid WS that shares a blocked op shows no load rather than an understated one", () => {
    assert.equal(wsOf(m, 5)?.load, null, "WS5 also produces op5");
  });
  it("preserves independent KPIs", () => {
    assertClose(k.styleSmv, 1.4);
    assertClose(k.pitchTime, 0.28);
    assertClose(k.ucl, 0.308);
    assertClose(k.taktTime, 60 / 170);
    assert.equal(k.minimumMP, 5);
    assertClose(k.totalRMan, 5);
    assertClose(k.layoutMP, 5);
    assert.equal(k.distinctOperators, 5);
    assertClose(k.potentialOutput, 300 / 1.4, "potential uses positions and standard work content");
  });
  it("preserves metrics of operations on valid workstations", () => {
    assertClose(opOf(m, 1)?.workload, 0.3);
    assertClose(opOf(m, 2)?.rate, 200);
    assertClose(wsOf(m, 1)?.load, 0.3);
    assert.equal(k.invalidAllocationCount, 2);
    assert.equal(k.unassignedOperationCount, 0);
  });
});

describe("Minute rule — values are never modified; formulas unchanged", () => {
  it("input is not mutated and reported values equal the entered ones", () => {
    const layout = baseLayout();
    layout.workstations[0] = { ...ws(1, { assign: [ref(1)], supMin: 7 }), assignMin: 65 };
    const before = JSON.stringify(layout);
    const m = computeLayoutMetrics(layout);
    assert.equal(JSON.stringify(layout), before);
    assert.equal(wsOf(m, 1)?.assignedMinutes, 65);
    assert.equal(wsOf(m, 1)?.assignedMinutesSource, "explicit");
    assert.equal(wsOf(m, 1)?.supportBudget, 7);
  });
  it("default layouts derive assigned = Av − support exactly as before (v3 rule)", () => {
    const m = computeLayoutMetrics(baseLayout());
    for (const w of m.workstations) {
      assert.equal(w.assignedMinutesSource, "derived");
      assert.equal(w.assignedMinutes, w.avMin - w.supportBudget);
      assert.equal(w.minuteCheck.valid, true);
    }
    assert.deepEqual(m.minuteViolations, []);
  });
  it("explicit assigned equal to the derived value gives bit-identical KPIs", () => {
    const explicit = baseLayout();
    explicit.workstations = explicit.workstations.map((w) => ({ ...w, assignMin: 60 }));
    assert.deepEqual(computeLayoutMetrics(explicit).kpis, computeLayoutMetrics(baseLayout()).kpis);
  });
});
