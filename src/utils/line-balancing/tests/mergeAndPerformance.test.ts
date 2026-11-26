// Unit tests for operator units / merged WS (F16, F19) and performance (F27).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildUnits, mergedGroupLoad, splitMergedAvailableMinutes } from "../workstationMerge.ts";
import { buildPerformanceLookup, resolvePerformance } from "../operatorPerformance.ts";
import { WarningCollector } from "../lineBalancingValidation.ts";
import { assertClose, hasWarning, ws } from "./lineBalancingFixtures.ts";

describe("Operator units (merge configs)", () => {
  const stations = [ws(1), ws(2), ws(3), ws(4)];

  it("builds one merged unit and standalone units for the rest", () => {
    const warnings = new WarningCollector();
    const units = buildUnits(stations, [{ wsIds: [3, 2] }], warnings);
    assert.deepEqual(units.map((u) => u.id), ["WS:1", "M:2,3", "WS:4"]);
    assert.equal(units[1]?.kind, "merged");
    assert.equal(warnings.items.length, 0);
  });
  it("ignores unknown WS and duplicate membership with warnings", () => {
    const warnings = new WarningCollector();
    const units = buildUnits(stations, [{ wsIds: [1, 2] }, { wsIds: [2, 3, 9] }], warnings);
    assert.deepEqual(units.map((u) => u.id), ["M:1,2", "WS:3", "WS:4"]);
    assert.ok(hasWarning(warnings.items, "DUPLICATE_MERGE_MEMBER", { wsNo: 2 }));
    assert.ok(hasWarning(warnings.items, "UNKNOWN_MERGE_WORKSTATION", { wsNo: 9 }));
    assert.ok(hasWarning(warnings.items, "MERGE_TOO_SMALL", { wsNo: 3 }));
  });
});

describe("Merged Av split (exact port of calculateMergedAvMinutesForGroup)", () => {
  it("0.20 : 0.20 → 30 / 30", () => {
    const split = splitMergedAvailableMinutes([0.2, 0.2]);
    assertClose(split[0], 30);
    assertClose(split[1], 30);
  });
  it("0.13 : 0.16 → exact 26.896… / 33.103… (no rounding), Σ = 60", () => {
    const split = splitMergedAvailableMinutes([0.13, 0.16]);
    assertClose(split[0], (60 * 0.13) / 0.29);
    assertClose((split[0] ?? 0) + (split[1] ?? 0), 60);
  });
  it("members without SMV share equally", () => {
    const split = splitMergedAvailableMinutes([0, 0, 0]);
    split.forEach((v) => assertClose(v, 20));
  });
  it("empty group → []", () => assert.deepEqual(splitMergedAvailableMinutes([]), []));
});

describe("F19 Merged group load", () => {
  it("(0.40 × 30 + 0.40 × 30) / 60 = 0.40 — not the v3 sum 0.80", () => {
    assertClose(mergedGroupLoad([{ load: 0.4, avMin: 30 }, { load: 0.4, avMin: 30 }]), 0.4);
  });
  it("uneven split: (0.25 × 40 + 0.45 × 20) / 60 = 0.3167", () => {
    assertClose(mergedGroupLoad([{ load: 0.25, avMin: 40 }, { load: 0.45, avMin: 20 }]), 19 / 60);
  });
  it("skips null member loads; null when none available", () => {
    assertClose(mergedGroupLoad([{ load: 0.4, avMin: 30 }, { load: null, avMin: 30 }]), 0.2);
    assert.equal(mergedGroupLoad([{ load: null, avMin: 30 }]), null);
  });
});

describe("F27 Performance resolution (rule Q3)", () => {
  const data = {
    operationHistory: [
      { operatorId: "Rahim", seq: 1, performance: 1.1, sampleCount: 40 },
      { operatorId: "Karim", seq: 1, performance: 0.9, sampleCount: 29 },
      { operatorId: "Mina", seq: 2, performance: 1.0, sampleCount: 20 },
      { operatorId: "Mina", seq: 2, performance: 0.7, sampleCount: 20 },
      { operatorId: "Bad", seq: 1, performance: -1, sampleCount: 50 },
    ],
    machineSkills: [
      { operatorId: "Karim", mcType: "ovl", performance: 0.95 },
      { operatorId: "Rahim", mcType: "OVL", performance: 0.5 },
    ],
  };
  const warnings = new WarningCollector();
  const lookup = buildPerformanceLookup(data, warnings);

  it("uses history with ≥ 30 samples, uncapped above 1.0", () => {
    assert.deepEqual(resolvePerformance(lookup, "Rahim", 1, "OVL"), { performance: 1.1, source: "history", sampleCount: 40 });
  });
  it("29 samples falls back to the machine-type skill (case-insensitive) and keeps the sample count", () => {
    assert.deepEqual(resolvePerformance(lookup, "Karim", 1, "OVL"), { performance: 0.95, source: "machineSkill", sampleCount: 29 });
  });
  it("several records are combined as a sample-weighted mean (20×1.0 + 20×0.7)/40 = 0.85", () => {
    const resolved = resolvePerformance(lookup, "Mina", 2, "OVL");
    assert.equal(resolved.source, "history");
    assert.equal(resolved.sampleCount, 40);
    assertClose(resolved.performance, 0.85);
  });
  it("no history and no skill → standard 1.0", () => {
    assert.deepEqual(resolvePerformance(lookup, "Nobody", 1, "OVL"), { performance: 1, source: "standard", sampleCount: 0 });
  });
  it("an unstaffed position uses standard performance", () => {
    assert.deepEqual(resolvePerformance(lookup, null, 1, "OVL"), { performance: 1, source: "standard", sampleCount: 0 });
  });
  it("invalid records are ignored with a warning", () => {
    assert.ok(hasWarning(warnings.items, "INVALID_PERFORMANCE"));
    assert.equal(resolvePerformance(lookup, "Bad", 1, "OVL").source, "standard");
  });
});
