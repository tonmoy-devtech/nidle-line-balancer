// ─── Scalar formulas ────────────────────────────────────────────────────────
// Pure, deterministic, unrounded. Every function returns `null` when its result
// cannot be computed (e.g. a zero divisor) instead of throwing or returning 0.
// Formula numbers (F1…F29) refer to the approved Phase 1 specification.

import { EPSILON, MINUTES_PER_HOUR, PERCENT } from "./lineBalancingConstants.ts";
import type { ControlStatus } from "../../types/pre-production/lineBalancing.types.ts";
import {
  isPercentBelowHundred,
  isValidNptPct,
  isPositivePercentUpToHundred,
  positiveOrNull,
} from "./lineBalancingValidation.ts";

/**
 * F1 — Style SMV (min/pc) = Σ valid OB SMV.
 * Callers pass only validated SMVs; non-positive / non-finite values are skipped
 * defensively so the sum can never be polluted.
 */
export function styleSmv(smvs: readonly number[]): number {
  let total = 0;
  for (const smv of smvs) {
    if (positiveOrNull(smv) !== null) total += smv;
  }
  return total;
}

/**
 * F2 — Effective SMV of each op in a section when a valid section M-SMV exists.
 * effSMV_i = smv_i × M ÷ Σ smv. Always derived from the ORIGINAL OB SMVs, so
 * repeated M-SMV edits never compound. Returns null when M cannot be applied.
 */
export function scaleSectionSmv(
  originalSmvs: readonly number[],
  manualSectionSmv: number,
): number[] | null {
  const total = styleSmv(originalSmvs);
  const m = positiveOrNull(manualSectionSmv);
  if (m === null || total <= 0 || m > total + EPSILON) return null;
  return originalSmvs.map((smv) => (smv * m) / total);
}

/** F3 — Pitch time / CL (min/pc) = Style SMV ÷ Planned MP. */
export function pitchTime(styleSmvValue: number, plannedMP: number): number | null {
  const mp = positiveOrNull(plannedMP);
  const smv = positiveOrNull(styleSmvValue);
  return mp === null || smv === null ? null : smv / mp;
}

/** F4 — Takt time (min/pc) = 60 ÷ target output per hour. */
export function taktTime(targetOutputPerHour: number | null): number | null {
  const target = positiveOrNull(targetOutputPerHour);
  return target === null ? null : MINUTES_PER_HOUR / target;
}

/** F5 — Minimum MP (persons) = ceil(Style SMV × target ÷ (60 × Eff)). */
export function minimumManpower(
  styleSmvValue: number,
  targetOutputPerHour: number | null,
  targetEfficiencyPct: number,
): number | null {
  const smv = positiveOrNull(styleSmvValue);
  const target = positiveOrNull(targetOutputPerHour);
  if (smv === null || target === null || !isPositivePercentUpToHundred(targetEfficiencyPct)) {
    return null;
  }
  const exact = (smv * target) / (MINUTES_PER_HOUR * (targetEfficiencyPct / PERCENT));
  // Guard against floating noise such as 4.000000000001 → 5.
  return Math.ceil(exact - EPSILON);
}

/** F6 — UCL / LCL (min/pc) = CL × (1 ± tolerance). LCL is clamped at 0. */
export function controlLimits(
  cl: number | null,
  balanceTolerancePct: number,
): { ucl: number; lcl: number } | null {
  if (cl === null || !isPercentBelowHundred(balanceTolerancePct)) return null;
  const tol = balanceTolerancePct / PERCENT;
  return { ucl: cl * (1 + tol), lcl: Math.max(0, cl * (1 - tol)) };
}

/** F12 — Workload (min/pc) = 60 ÷ rate (pcs/hr). */
export function workloadFromRate(rate: number | null): number | null {
  const r = positiveOrNull(rate);
  return r === null ? null : MINUTES_PER_HOUR / r;
}

/** F13 — A.MAN (persons) = Σ (assigned + support) allocated minutes ÷ 60. */
export function allocatedManpower(allocatedMinutes: number): number {
  return allocatedMinutes / MINUTES_PER_HOUR;
}

/** F14 — R.MAN (persons) = OB SMV ÷ CL. */
export function requiredManpower(smv: number | null, cl: number | null): number | null {
  const pitch = positiveOrNull(cl);
  return smv === null || pitch === null ? null : smv / pitch;
}

/** F15 — Manpower gap (persons) = A.MAN − R.MAN. Positive = over-staffed. */
export function manpowerGap(aMan: number, rMan: number | null): number | null {
  return rMan === null ? null : aMan - rMan;
}

/**
 * F21 — Potential output (pcs/hr) = Layout MP × 60 ÷ work content.
 * Approved basis: the layout's EFFECTIVE work content (M-SMV aware), which
 * equals the OB Style SMV whenever no M-SMV is applied.
 */
export function potentialOutput(layoutMP: number, workContent: number): number | null {
  const mp = positiveOrNull(layoutMP);
  const content = positiveOrNull(workContent);
  return mp === null || content === null ? null : (mp * MINUTES_PER_HOUR) / content;
}

/** F22 — Standard-pace output (pcs/hr) = 60 ÷ bottleneck workload. (Formerly "actual output"; renamed in N1 so it is never confused with observed IoT output.) */
export function standardPaceOutput(bottleneckWorkload: number | null): number | null {
  const bottleneck = positiveOrNull(bottleneckWorkload);
  return bottleneck === null ? null : MINUTES_PER_HOUR / bottleneck;
}

/** F23 — Balancing loss (pcs/hr) = Potential − Actual; loss % = loss ÷ Potential × 100. */
export function balancingLoss(
  potential: number | null,
  actual: number | null,
): { loss: number; lossPct: number } | null {
  const p = positiveOrNull(potential);
  if (p === null || actual === null) return null;
  const loss = p - actual;
  return { loss, lossPct: (loss / p) * PERCENT };
}

/** F24 — Balance efficiency (%) = Actual ÷ Potential × 100. */
export function balanceEfficiency(potential: number | null, actual: number | null): number | null {
  const p = positiveOrNull(potential);
  return p === null || actual === null ? null : (actual / p) * PERCENT;
}

/** F25 — Planned output (pcs/hr) = Actual × target efficiency. */
export function plannedOutput(actual: number | null, targetEfficiencyPct: number): number | null {
  if (actual === null || !isPositivePercentUpToHundred(targetEfficiencyPct)) return null;
  return actual * (targetEfficiencyPct / PERCENT);
}

/** F26 — Line efficiency (%) = output × Style SMV ÷ (Layout MP × 60) × 100. */
export function lineEfficiency(
  outputPerHour: number | null,
  styleSmvValue: number,
  layoutMP: number,
): number | null {
  const mp = positiveOrNull(layoutMP);
  const smv = positiveOrNull(styleSmvValue);
  if (outputPerHour === null || mp === null || smv === null) return null;
  return ((outputPerHour * smv) / (mp * MINUTES_PER_HOUR)) * PERCENT;
}

/**
 * F29 — Predicted output (pcs/hr) = 60 ÷ predicted bottleneck × (1 − NPT%).
 * NPT is deducted here and nowhere else.
 */
export function predictedOutput(
  predictedBottleneckWorkload: number | null,
  expectedNptPct: number,
): number | null {
  const bottleneck = positiveOrNull(predictedBottleneckWorkload);
  if (bottleneck === null || !isValidNptPct(expectedNptPct)) return null;
  return (MINUTES_PER_HOUR / bottleneck) * (1 - expectedNptPct / PERCENT);
}

/** Classifies a workload / load against the control band. */
export function controlStatus(
  value: number | null,
  limits: { ucl: number; lcl: number } | null,
): ControlStatus | null {
  if (value === null || limits === null) return null;
  if (value > limits.ucl + EPSILON) return "over";
  if (value < limits.lcl - EPSILON) return "under";
  return "within";
}
