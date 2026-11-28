// Unit tests for the scalar formulas (F1–F6, F12–F15, F21–F26, F29).
import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  standardPaceOutput,
  allocatedManpower,
  balanceEfficiency,
  balancingLoss,
  controlLimits,
  controlStatus,
  lineEfficiency,
  manpowerGap,
  minimumManpower,
  pitchTime,
  plannedOutput,
  potentialOutput,
  predictedOutput,
  requiredManpower,
  scaleSectionSmv,
  styleSmv,
  taktTime,
  workloadFromRate,
} from "../lineBalancingCalculations.ts";
import { assertClose } from "./lineBalancingFixtures.ts";

describe("F1 Style SMV", () => {
  it("sums OB SMVs: 0.30+0.60+0.25+0.10+0.15 = 1.40", () => {
    assertClose(styleSmv([0.3, 0.6, 0.25, 0.1, 0.15]), 1.4);
  });
  it("is 0 for an empty OB", () => {
    assert.equal(styleSmv([]), 0);
  });
  it("skips zero, negative, NaN and Infinity defensively", () => {
    assertClose(styleSmv([0.3, 0, -0.2, Number.NaN, Number.POSITIVE_INFINITY, 0.1]), 0.4);
  });
});

describe("F2 Effective SMV (section M-SMV scaling)", () => {
  it("scales Label 0.10 + Care Label 0.15 with M 0.20 to 0.08 + 0.12", () => {
    const scaled = scaleSectionSmv([0.1, 0.15], 0.2);
    assert.ok(scaled);
    assertClose(scaled[0], 0.08);
    assertClose(scaled[1], 0.12);
    assertClose((scaled[0] ?? 0) + (scaled[1] ?? 0), 0.2, "Σ scaled = M");
  });
  it("a single-op section takes M as its own SMV", () => {
    assertClose(scaleSectionSmv([0.6], 0.45)?.[0], 0.45);
  });
  it("M equal to the section total leaves SMVs unchanged", () => {
    const scaled = scaleSectionSmv([0.1, 0.15], 0.25);
    assertClose(scaled?.[0], 0.1);
    assertClose(scaled?.[1], 0.15);
  });
  it("re-applying a new M always scales from the original SMVs (no compounding)", () => {
    const original = [0.1, 0.15];
    scaleSectionSmv(original, 0.2); // first edit
    const second = scaleSectionSmv(original, 0.18); // second edit
    assertClose(second?.[0], 0.072);
    assertClose(second?.[1], 0.108);
    assert.deepEqual(original, [0.1, 0.15], "originals are not mutated");
  });
  it("rejects M above the section total, M ≤ 0, NaN, and a zero section", () => {
    assert.equal(scaleSectionSmv([0.1, 0.15], 0.3), null);
    assert.equal(scaleSectionSmv([0.1, 0.15], 0), null);
    assert.equal(scaleSectionSmv([0.1, 0.15], -0.1), null);
    assert.equal(scaleSectionSmv([0.1, 0.15], Number.NaN), null);
    assert.equal(scaleSectionSmv([], 0.2), null);
  });
});

describe("F3 Pitch time (CL)", () => {
  it("1.40 / 5 = 0.28 min", () => assertClose(pitchTime(1.4, 5), 0.28));
  it("is null for MP 0, negative MP, NaN, or SMV 0", () => {
    assert.equal(pitchTime(1.4, 0), null);
    assert.equal(pitchTime(1.4, -5), null);
    assert.equal(pitchTime(1.4, Number.NaN), null);
    assert.equal(pitchTime(0, 5), null);
  });
});

describe("F4 Takt time", () => {
  it("60 / 170 = 0.352941… min", () => assertClose(taktTime(170), 60 / 170));
  it("is null for null, 0 or negative targets", () => {
    assert.equal(taktTime(null), null);
    assert.equal(taktTime(0), null);
    assert.equal(taktTime(-10), null);
  });
});

describe("F5 Minimum MP", () => {
  it("ceil(1.40 × 170 / (60 × 0.85)) = ceil(4.667) = 5", () => {
    assert.equal(minimumManpower(1.4, 170, 85), 5);
  });
  it("an exact integer is not pushed up by floating noise (1.5 × 34 / 51 = 1)", () => {
    assert.equal(minimumManpower(1.5, 34, 85), 1);
  });
  it("is null when efficiency is 0 / >100, target is missing, or SMV is 0", () => {
    assert.equal(minimumManpower(1.4, 170, 0), null);
    assert.equal(minimumManpower(1.4, 170, 101), null);
    assert.equal(minimumManpower(1.4, null, 85), null);
    assert.equal(minimumManpower(0, 170, 85), null);
  });
  it("accepts 100 % efficiency: ceil(1.40 × 170 / 60) = ceil(3.967) = 4", () => {
    assert.equal(minimumManpower(1.4, 170, 100), 4);
  });
});

describe("F6 UCL / LCL", () => {
  it("CL 0.28 ± 10 % = 0.308 / 0.252", () => {
    const limits = controlLimits(0.28, 10);
    assertClose(limits?.ucl, 0.308);
    assertClose(limits?.lcl, 0.252);
  });
  it("tolerance 0 gives UCL = LCL = CL", () => {
    const limits = controlLimits(0.28, 0);
    assertClose(limits?.ucl, 0.28);
    assertClose(limits?.lcl, 0.28);
  });
  it("rejects tolerance ≥ 100, negative tolerance, and a null CL", () => {
    assert.equal(controlLimits(0.28, 100), null);
    assert.equal(controlLimits(0.28, -1), null);
    assert.equal(controlLimits(null, 10), null);
  });
  it("classifies values against the band", () => {
    const limits = { ucl: 0.308, lcl: 0.252 };
    assert.equal(controlStatus(0.3334, limits), "over");
    assert.equal(controlStatus(0.3, limits), "within");
    assert.equal(controlStatus(0.308, limits), "within", "boundary counts as within");
    assert.equal(controlStatus(0.25, limits), "under");
    assert.equal(controlStatus(null, limits), null);
    assert.equal(controlStatus(0.3, null), null);
  });
});

describe("F12 Workload from rate", () => {
  it("200 pcs/hr → 0.30 min/pc", () => assertClose(workloadFromRate(200), 0.3));
  it("null for 0 / null rates", () => {
    assert.equal(workloadFromRate(0), null);
    assert.equal(workloadFromRate(null), null);
  });
});

describe("F13–F15 A.MAN, R.MAN, gap", () => {
  it("A.MAN: 24 min → 0.4, 120 min → 2.0", () => {
    assertClose(allocatedManpower(24), 0.4);
    assertClose(allocatedManpower(120), 2);
  });
  it("R.MAN: 0.60 / 0.28 = 2.142857…", () => assertClose(requiredManpower(0.6, 0.28), 0.6 / 0.28));
  it("R.MAN is null without a CL", () => assert.equal(requiredManpower(0.6, null), null));
  it("gap: 2.0 − 2.142857 = −0.142857", () => assertClose(manpowerGap(2, 0.6 / 0.28), 2 - 0.6 / 0.28));
  it("gap is null without R.MAN", () => assert.equal(manpowerGap(2, null), null));
});

describe("F21–F24 Potential, Actual, Balancing loss, Balance efficiency", () => {
  it("Potential = 5 × 60 / 1.40 = 214.2857", () => assertClose(potentialOutput(5, 1.4), 300 / 1.4));
  it("Actual = 60 / 0.30 = 200", () => assertClose(standardPaceOutput(0.3), 200));
  it("Loss = 14.2857 pcs/hr = 6.667 %", () => {
    const loss = balancingLoss(300 / 1.4, 200);
    assertClose(loss?.loss, 300 / 1.4 - 200);
    assertClose(loss?.lossPct, ((300 / 1.4 - 200) / (300 / 1.4)) * 100);
    assertClose(loss?.lossPct, 100 / 15, "6.6667 %");
  });
  it("Balance efficiency = 200 / 214.2857 = 93.333 %", () => {
    assertClose(balanceEfficiency(300 / 1.4, 200), 1400 / 15);
  });
  it("loss % + balance efficiency = 100 %", () => {
    const p = 300 / 1.4;
    assertClose((balancingLoss(p, 180)?.lossPct ?? 0) + (balanceEfficiency(p, 180) ?? 0), 100);
  });
  it("all are null when inputs are missing or zero", () => {
    assert.equal(potentialOutput(0, 1.4), null);
    assert.equal(potentialOutput(5, 0), null);
    assert.equal(standardPaceOutput(null), null);
    assert.equal(standardPaceOutput(0), null);
    assert.equal(balancingLoss(null, 200), null);
    assert.equal(balancingLoss(214, null), null);
    assert.equal(balanceEfficiency(0, 200), null);
  });
});

describe("F25 Planned output and F26 Line efficiency", () => {
  it("Planned = 200 × 0.85 = 170", () => assertClose(plannedOutput(200, 85), 170));
  it("Line efficiency at 170: 170 × 1.40 / (5 × 60) = 79.333 %", () => {
    assertClose(lineEfficiency(170, 1.4, 5), (238 / 300) * 100);
  });
  it("at standard pace (200/hr) line efficiency equals balance efficiency", () => {
    assertClose(lineEfficiency(200, 1.4, 5), balanceEfficiency(300 / 1.4, 200) ?? Number.NaN);
  });
  it("Line efficiency = balance efficiency × target efficiency", () => {
    const planned = plannedOutput(200, 85);
    assertClose(lineEfficiency(planned, 1.4, 5), ((balanceEfficiency(300 / 1.4, 200) ?? 0) * 85) / 100);
  });
  it("null for invalid inputs", () => {
    assert.equal(plannedOutput(200, 0), null);
    assert.equal(plannedOutput(null, 85), null);
    assert.equal(lineEfficiency(null, 1.4, 5), null);
    assert.equal(lineEfficiency(170, 1.4, 0), null);
  });
});

describe("F29 Predicted output", () => {
  it("60 / (60/185) × (1 − 5 %) = 175.75", () => assertClose(predictedOutput(60 / 185, 5), 175.75));
  it("NPT 0 leaves the output unchanged", () => assertClose(predictedOutput(60 / 185, 0), 185));
  it("rejects NPT ≥ 100 or negative, and a missing bottleneck", () => {
    assert.equal(predictedOutput(0.3, 100), null);
    assert.equal(predictedOutput(0.3, -1), null);
    assert.equal(predictedOutput(null, 5), null);
  });
});
