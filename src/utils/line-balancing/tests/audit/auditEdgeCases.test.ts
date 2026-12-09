// Audit §3/§4/§7 — the four approved business rules, the requested edge cases,
// and regression tests for issues found during the audit (P1, P3, P4, P2-doc).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { computeLayoutMetrics } from "../../layoutMetrics.ts";
import { DEFAULT_SETTINGS, MIN_PERFORMANCE_SAMPLES } from "../../lineBalancingConstants.ts";
import type { LayoutInput, LayoutMetrics, OperationPerformanceRecord } from "../../../../types/pre-production/lineBalancing.types.ts";
import { assertClose, baseLayout, hasWarning, op, ref, ws } from "../lineBalancingFixtures.ts";

const opOf = (m: LayoutMetrics, seq: number) => m.operations.find((o) => o.seq === seq);
const wsOf = (m: LayoutMetrics, no: number) => m.workstations.find((w) => w.no === no);
const withWs5 = (assign: ReturnType<typeof ref>[], extra: Partial<Parameters<typeof ws>[1]> = {}): LayoutInput => {
  const layout = baseLayout();
  layout.workstations[4] = ws(5, { assign, ...extra });
  return layout;
};

// ── Q1 — M-SMV ──────────────────────────────────────────────────────────────
describe("Business rule Q1 — section M-SMV", () => {
  it("distributes proportionally: 0.10 + 0.15 with M 0.20 → 0.08 + 0.12, Σ = 0.20", () => {
    const m = computeLayoutMetrics(withWs5([ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.2 })]));
    const e = wsOf(m, 5)?.entries ?? [];
    assertClose(e.find((x) => x.seq === 4)?.effectiveSmv, 0.08);
    assertClose(e.find((x) => x.seq === 5)?.effectiveSmv, 0.12);
    assertClose(e.reduce((s, x) => s + x.effectiveSmv, 0), 0.2, "Σ adjusted = entered M");
  });
  it("keeps the original OB SMV unchanged (result and input)", () => {
    const layout = withWs5([ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.2 })]);
    const m = computeLayoutMetrics(layout);
    assert.equal(opOf(m, 4)?.smv, 0.1);
    assert.equal(opOf(m, 5)?.smv, 0.15);
    assert.equal(layout.ob[3]?.smv, 0.1, "input OB not mutated");
    assertClose(m.kpis.styleSmv, 1.4);
  });
  it("repeated edits do not compound: 0.20 then 0.18 equals a fresh 0.18", () => {
    const layout = withWs5([ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.2 })]);
    computeLayoutMetrics(layout); // first edit
    layout.workstations[4] = ws(5, { assign: [ref(4, { manualSmv: 0.18 }), ref(5, { manualSmv: 0.18 })] });
    const edited = computeLayoutMetrics(layout);
    const fresh = computeLayoutMetrics(withWs5([ref(4, { manualSmv: 0.18 }), ref(5, { manualSmv: 0.18 })]));
    assert.deepEqual(edited, fresh);
    assertClose(wsOf(edited, 5)?.entries[0]?.effectiveSmv, 0.072);
  });
  it("lower M than original is accepted; higher M is rejected with a warning", () => {
    const lower = computeLayoutMetrics(withWs5([ref(4, { manualSmv: 0.2 }), ref(5, { manualSmv: 0.2 })]));
    assert.equal(wsOf(lower, 5)?.assignManualSmv, 0.2);
    const higher = computeLayoutMetrics(withWs5([ref(4, { manualSmv: 0.3 }), ref(5, { manualSmv: 0.3 })]));
    assert.equal(wsOf(higher, 5)?.assignManualSmv, null);
    assert.ok(hasWarning(higher.warnings, "MANUAL_SMV_EXCEEDS_SECTION", { wsNo: 5 }));
    assertClose(wsOf(higher, 5)?.entries[0]?.effectiveSmv, 0.1, "falls back to OB SMV");
  });
  it("zero-SMV section and negative M are handled safely", () => {
    const zero = baseLayout();
    zero.ob[3] = op(4, "Label Attach", "SNLS", 0);
    zero.workstations[4] = ws(5, { assign: [ref(4, { manualSmv: 0.05 })] });
    const mz = computeLayoutMetrics(zero);
    assert.ok(hasWarning(mz.warnings, "ZERO_SECTION_SMV", { wsNo: 5 }));
    const neg = computeLayoutMetrics(withWs5([ref(4, { manualSmv: -0.2 }), ref(5, { manualSmv: -0.2 })]));
    assert.ok(hasWarning(neg.warnings, "INVALID_MANUAL_SMV", { wsNo: 5 }));
  });
});

// ── Q2 — Potential output on Layout MP ──────────────────────────────────────
describe("Business rule Q2 — Potential output uses Layout MP", () => {
  const layout = baseLayout();
  layout.settings.plannedMP = 6;
  const k = computeLayoutMetrics(layout).kpis;
  it("Planned MP and Layout MP are separate fields (6 vs 5)", () => {
    assert.equal(k.plannedMP, 6);
    assertClose(k.layoutMP, 5);
  });
  it("Potential = 5 × 60 / 1.40 = 214.2857 (independently: 300/1.4), not 6 × 60 / 1.40 = 257.14", () => {
    assertClose(k.potentialOutput, 300 / 1.4);
    assert.ok(Math.abs((k.potentialOutput ?? 0) - 360 / 1.4) > 1);
  });
  it("potential, actual (standard pace), planned and predicted are distinct fields; no observed output is computed", () => {
    for (const key of ["potentialOutput", "standardPaceOutput", "plannedOutput", "predictedOutput"] as const) assert.ok(key in k);
    assert.ok(!Object.keys(k).some((key) => key.toLowerCase().includes("observed")));
  });
});

// ── Q3 — Performance fallback & sample counting ─────────────────────────────
describe("Business rule Q3 — performance fallback (history ≥ 30 → skill → 100 %)", () => {
  const perfFor = (history: OperationPerformanceRecord[], skill = true) => {
    const layout = baseLayout();
    layout.performance = {
      operationHistory: history,
      machineSkills: skill ? [{ operatorId: "OP1", mcType: "OVL", performance: 0.9 }] : [],
    };
    return wsOf(computeLayoutMetrics(layout), 1)?.entries[0]?.performance;
  };
  const rec = (sampleCount: number, performance = 1.2): OperationPerformanceRecord => ({ operatorId: "OP1", seq: 1, performance, sampleCount });

  it("threshold constant is 30", () => assert.equal(MIN_PERFORMANCE_SAMPLES, 30));
  for (const [n, source, perf] of [[0, "machineSkill", 0.9], [1, "machineSkill", 0.9], [29, "machineSkill", 0.9], [30, "history", 1.2], [31, "history", 1.2], [500, "history", 1.2]] as const) {
    it(`${n} samples → ${source} (${perf})`, () => {
      const p = perfFor([rec(n)]);
      assert.equal(p?.source, source);
      assertClose(p?.performance, perf);
      assert.equal(p?.sampleCount, n);
    });
  }
  it("no history and no skill → standard 1.0", () => {
    assert.deepEqual(perfFor([], false), { performance: 1, source: "standard", sampleCount: 0 });
  });
  it("records combine: 15 + 15 samples = 30 → history, weighted mean (15×1.2 + 15×1.0)/30 = 1.1", () => {
    const p = perfFor([rec(15, 1.2), rec(15, 1.0)]);
    assert.equal(p?.source, "history");
    assertClose(p?.performance, 1.1);
  });
  it("invalid / incomplete samples are not counted (29 valid + invalid records stays below 30)", () => {
    const p = perfFor([rec(29), rec(5, Number.NaN), rec(5, -1), rec(Number.NaN), rec(-3), rec(Number.POSITIVE_INFINITY)]);
    assert.equal(p?.source, "machineSkill");
    assert.equal(p?.sampleCount, 29);
  });
  it("REGRESSION P3: fractional sample counts are invalid (30.5 is not history)", () => {
    const layout = baseLayout();
    layout.performance = { operationHistory: [rec(30.5)], machineSkills: [] };
    const m = computeLayoutMetrics(layout);
    assert.equal(wsOf(m, 1)?.entries[0]?.performance.source, "standard");
    assert.ok(hasWarning(m.warnings, "INVALID_PERFORMANCE", { seq: 1 }));
  });
});

// ── Q4 — Expected NPT % ─────────────────────────────────────────────────────
describe("Business rule Q4 — Expected NPT %", () => {
  const withNpt = (npt: number) => {
    const layout = baseLayout();
    layout.settings.expectedNptPct = npt;
    return computeLayoutMetrics(layout);
  };
  it("default is 0 %", () => assert.equal(DEFAULT_SETTINGS.expectedNptPct, 0));
  it("accepted range 0 ≤ NPT ≤ 10 (the same range as the settings inputs): 0 and 10 accepted", () => {
    assert.ok(!hasWarning(withNpt(0).warnings, "INVALID_NPT"));
    assert.ok(!hasWarning(withNpt(10).warnings, "INVALID_NPT"));
    assertClose(withNpt(10).kpis.predictedOutput, 200 * 0.9);
  });
  for (const bad of [10.01, 99.9, 100, -0.1, Number.NaN, Number.POSITIVE_INFINITY]) {
    it(`rejects ${bad} → warning and default 0 %`, () => {
      const m = withNpt(bad);
      assert.ok(hasWarning(m.warnings, "INVALID_NPT"));
      assertClose(m.kpis.predictedOutput, 200);
    });
  }
  it("effect: predicted = 200 × (1 − 0.08) = 184 at NPT 8 %", () => assertClose(withNpt(8).kpis.predictedOutput, 184));
  it("never deducted twice: actual, planned, balance unchanged; predicted line eff uses predicted output once", () => {
    const k = withNpt(8).kpis;
    assertClose(k.standardPaceOutput, 200);
    assertClose(k.plannedOutput, 170);
    assertClose(k.balanceEfficiencyPct, 1400 / 15);
    assertClose(k.predictedLineEfficiencyPct, ((184 * 1.4) / 300) * 100);
  });
});

// ── Edge cases & failure scenarios ─────────────────────────────────────────
describe("Edge cases — fail safely with meaningful warnings", () => {
  it("zero, missing (undefined) and negative SMV are excluded with INVALID_SMV", () => {
    const layout = baseLayout();
    layout.ob.push(op(6, "Zero", "SNLS", 0), { ...op(7, "Missing", "SNLS", 0), smv: undefined as unknown as number }, op(8, "Neg", "SNLS", -0.1));
    const m = computeLayoutMetrics(layout);
    for (const seq of [6, 7, 8]) assert.ok(hasWarning(m.warnings, "INVALID_SMV", { seq }), `seq ${seq}`);
    assertClose(m.kpis.styleSmv, 1.4);
  });
  it("zero planned manpower and zero layout manpower give null (not 0 or Infinity) KPIs", () => {
    const zeroPlanned = baseLayout();
    zeroPlanned.settings.plannedMP = 0;
    const a = computeLayoutMetrics(zeroPlanned).kpis;
    assert.equal(a.pitchTime, null);
    assert.equal(a.ucl, null);
    const noStations = computeLayoutMetrics({ ...baseLayout(), workstations: [] }).kpis;
    assert.equal(noStations.layoutMP, 0);
    assert.equal(noStations.potentialOutput, null);
    assert.equal(noStations.standardPaceOutput, null);
  });
  it("missing operator → unstaffed position, standard performance", () => {
    const layout = baseLayout();
    layout.workstations[0] = ws(1, { assign: [ref(1)], operator: "null" });
    const m = computeLayoutMetrics(layout);
    assert.equal(m.kpis.unstaffedPositions, 1);
    assert.equal(wsOf(m, 1)?.entries[0]?.performance.source, "standard");
  });
  it("unavailable operator → OPERATOR_UNAVAILABLE error", () => {
    const m = computeLayoutMetrics(baseLayout({ availableOperatorIds: ["OP1", "OP2", "OP3", "OP4"] }));
    assert.ok(hasWarning(m.warnings, "OPERATOR_UNAVAILABLE", { operatorId: "OP5" }));
  });
  it("zero available minutes → INVALID_AVAILABLE_MINUTES on the WS, INVALID_ALLOCATION on its op, outputs null", () => {
    const layout = baseLayout();
    layout.workstations[0] = ws(1, { assign: [ref(1)], avMin: 0 });
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "INVALID_AVAILABLE_MINUTES", { wsNo: 1 }));
    assert.ok(hasWarning(m.warnings, "INVALID_ALLOCATION", { seq: 1 }));
    assert.equal(m.kpis.standardPaceOutput, null);
  });
  it("RESOLVED P2: support > available blocks every dependent KPI (no phantom minutes)", () => {
    const layout = baseLayout();
    layout.workstations.push(ws(6, { support: [ref(3)], supMin: 120 }));
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "SUPPORT_EXCEEDS_AVAILABLE", { wsNo: 6 }));
    assert.ok(hasWarning(m.warnings, "INVALID_ALLOCATION", { seq: 3 }));
    assert.equal(m.kpis.totalAMan, null, "phantom minutes never reach A.MAN");
    for (const k of ["standardPaceOutput", "balancingLoss", "balanceEfficiencyPct", "plannedOutput", "predictedOutput"] as const) {
      assert.equal(m.kpis[k], null, k);
    }
  });
  it("an operation done only through support minutes is computed and reported (info)", () => {
    const layout = baseLayout();
    layout.workstations[4] = ws(5, { assign: [ref(4)] });
    layout.workstations.push(ws(6, { support: [ref(5)], supMin: 30 }));
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "SUPPORT_ONLY_OPERATION", { seq: 5 }));
    assertClose(opOf(m, 5)?.rate, 200, "30 min / 0.15");
    assert.deepEqual(opOf(m, 5)?.supportWsNos, [6]);
  });
  it("invalid machine-skill records are ignored with a warning", () => {
    const layout = baseLayout();
    layout.performance = {
      operationHistory: [],
      machineSkills: [
        { operatorId: "OP1", mcType: "OVL", performance: 0 },
        { operatorId: "", mcType: "OVL", performance: 0.9 },
        { operatorId: "OP1", mcType: " ", performance: 0.9 },
      ],
    };
    const m = computeLayoutMetrics(layout);
    assert.equal(m.warnings.filter((w) => w.code === "INVALID_PERFORMANCE").length, 3);
    assert.equal(wsOf(m, 1)?.entries[0]?.performance.source, "standard");
  });
  it("missing operator skill data → standard 1.0 (no crash)", () => {
    const layout = baseLayout();
    layout.performance = { operationHistory: [], machineSkills: [] };
    const m = computeLayoutMetrics(layout);
    assert.ok(m.workstations.every((w) => w.entries.every((e) => e.performance.source === "standard")));
  });
  for (const eff of [0, 101, -5, Number.NaN]) {
    it(`invalid efficiency ${eff} → INVALID_EFFICIENCY, Minimum MP and Planned Output null`, () => {
      const layout = baseLayout();
      layout.settings.targetEfficiencyPct = eff;
      const m = computeLayoutMetrics(layout);
      assert.ok(hasWarning(m.warnings, "INVALID_EFFICIENCY"));
      assert.equal(m.kpis.minimumMP, null);
      assert.equal(m.kpis.plannedOutput, null);
      assert.equal(m.kpis.plannedLineEfficiencyPct, null);
    });
  }
  it("decimal precision: no rounding inside the engine; float noise ≤ 1e-12", () => {
    const layout = { ...baseLayout(), ob: [op(1, "A", "OVL", 0.1), op(2, "B", "OVL", 0.2)],
      workstations: [ws(1, { assign: [ref(1), ref(2)] })] };
    layout.settings = { ...layout.settings, plannedMP: 1 };
    const k = computeLayoutMetrics(layout).kpis;
    assert.equal(k.styleSmv, 0.1 + 0.2, "raw float sum is kept (0.30000000000000004)");
    assertClose(k.styleSmv, 0.3, "within tolerance", 1e-12);
    assertClose(k.standardPaceOutput, 200, "60 / 0.3", 1e-12);
  });
  it("decimal precision: a workload exactly on the UCL boundary is 'within' despite float noise", () => {
    const layout = { ...baseLayout(), ob: [op(1, "A", "OVL", 0.308)], workstations: [ws(1, { assign: [ref(1)] })] };
    layout.settings = { ...layout.settings, plannedMP: 1, balanceTolerancePct: 0 };
    const m = computeLayoutMetrics(layout);
    assert.equal(opOf(m, 1)?.controlStatus, "within");
    assert.ok(!hasWarning(m.warnings, "OVER_UCL"));
  });
  it("empty operation breakdown → EMPTY_OB, all KPIs finite or null", () => {
    const m = computeLayoutMetrics({ ob: [], workstations: [], settings: baseLayout().settings });
    assert.ok(hasWarning(m.warnings, "EMPTY_OB"));
    for (const v of Object.values(m.kpis)) if (typeof v === "number") assert.ok(Number.isFinite(v));
  });
  it("duplicate operation sequence → DUPLICATE_SEQUENCE; duplicate DB ids on distinct seqs are harmless", () => {
    const dupSeq = baseLayout();
    dupSeq.ob.push(op(2, "Dup", "OVL", 1));
    assert.ok(hasWarning(computeLayoutMetrics(dupSeq).warnings, "DUPLICATE_SEQUENCE", { seq: 2 }));
    const dupId = baseLayout();
    dupId.ob = dupId.ob.map((o) => ({ ...o, id: 7 }));
    const m = computeLayoutMetrics(dupId);
    assertClose(m.kpis.standardPaceOutput, 200);
    assert.ok(!m.warnings.some((w) => w.severity === "error"));
  });
  it("identical inputs give identical outputs (10 runs) and input order does not matter", () => {
    const first = computeLayoutMetrics(baseLayout());
    for (let i = 0; i < 10; i++) assert.deepEqual(computeLayoutMetrics(baseLayout()), first);
    // REGRESSION P5: reversed OB rows, WS order and section ref order give BIT-identical KPIs.
    const shuffled = baseLayout();
    shuffled.workstations = [...shuffled.workstations].reverse();
    shuffled.ob = [...shuffled.ob].reverse();
    shuffled.workstations = shuffled.workstations.map((w) => ({ ...w, assignOps: [...w.assignOps].reverse() }));
    assert.deepEqual(computeLayoutMetrics(shuffled).kpis, first.kpis);
  });
});

// ── Coverage gaps closed during the audit ───────────────────────────────────
describe("Gap closure — formulas that previously had only basic tests", () => {
  it("F16/F13: a part-time standalone position (Av 45) counts 0.75 person; Σ A.MAN still = Layout MP", () => {
    const layout = baseLayout();
    layout.workstations[3] = ws(4, { assign: [ref(3)], avMin: 45 });
    const m = computeLayoutMetrics(layout);
    assertClose(m.kpis.layoutMP, 4.75);
    assertClose(m.kpis.totalAMan, 4.75);
    assertClose(opOf(m, 3)?.workload, (0.25 * 60) / 45, "Sleeve Hem 0.3333");
    assertClose(m.kpis.potentialOutput, (4.75 * 60) / 1.4);
  });
  it("F11/F12: split op with M-SMV on ONE station only — rates add per station (60/0.40 + 60/0.60 = 250)", () => {
    const layout = baseLayout();
    layout.workstations[1] = ws(2, { assign: [ref(2, { manualSmv: 0.4 })] });
    const m = computeLayoutMetrics(layout);
    assertClose(opOf(m, 2)?.rate, 250);
    assertClose(opOf(m, 2)?.workload, 0.24);
    assertClose(opOf(m, 2)?.effectiveWorkContent, 120 / 250, "0.48 min of work per piece");
    assertClose(opOf(m, 2)?.aMan, 2, "A.MAN counts minutes, not SMV");
    assertClose(opOf(m, 2)?.rMan, 0.6 / 0.28, "R.MAN keeps the OB SMV");
  });
});

// ── Regressions for issues found in the audit ───────────────────────────────
describe("Regression — audit issues", () => {
  it("P1: duplicate WS number is rejected; first WS kept; no op is double-counted", () => {
    const layout = baseLayout();
    layout.workstations[3] = ws(1, { assign: [ref(3)] }); // second "WS1"
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "DUPLICATE_WORKSTATION_NUMBER", { wsNo: 1 }));
    assertClose(opOf(m, 1)?.rate, 200, "WS1's own op is kept");
    assert.equal(opOf(m, 3)?.rate, null, "the duplicate's op is not double-counted");
    assert.ok(hasWarning(m.warnings, "UNASSIGNED_OPERATION", { seq: 3 }));
    assert.equal(m.workstations.filter((w) => w.no === 1).length, 1);
    assert.ok(!hasWarning(m.warnings, "DUPLICATE_OPERATOR"), "no misleading side-effect warning");
  });
  for (const bad of [0, -1, 1.5, Number.NaN]) {
    it(`P1: invalid WS number ${bad} is rejected`, () => {
      const layout = baseLayout();
      layout.workstations.push({ ...ws(9, { assign: [ref(3)] }), no: bad });
      const m = computeLayoutMetrics(layout);
      assert.ok(hasWarning(m.warnings, "INVALID_WORKSTATION_NUMBER"));
      assertClose(opOf(m, 3)?.rate, 240, "op3 counted once (WS4 only)");
    });
  }
  it("P4: an empty member of an active merged group is reported as idle", () => {
    const layout = baseLayout();
    layout.workstations[4] = ws(5, { assign: [ref(4), ref(5)], avMin: 30, operator: "OP5" });
    layout.workstations.push(ws(6, { avMin: 30, operator: "OP5" }));
    layout.mergeConfigs = [{ id: null, wsIds: [5, 6] }];
    const m = computeLayoutMetrics(layout);
    assert.ok(hasWarning(m.warnings, "IDLE_ASSIGN_CAPACITY", { wsNo: 6 }));
    assertClose(m.kpis.layoutMP, 5);
    assertClose(m.kpis.totalAMan, 4.5, "idle 30 min = 0.5 person not allocated");
  });
});
