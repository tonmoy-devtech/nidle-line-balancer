// ─── Input validation helpers ───────────────────────────────────────────────
// Pure helpers that turn untrusted user / API values into either a usable
// number or `null`. They never throw and never round.

import { DEFAULT_EXPECTED_NPT_PCT, EMPTY_OPERATOR_VALUES, EPSILON, MAX_EXPECTED_NPT_PCT, PERCENT } from "./lineBalancingConstants.ts";
import type {
  EngineWarning,
  MinuteCheck,
  MinuteViolationReason,
  WarningCode,
  WarningSeverity,
} from "../../types/pre-production/lineBalancing.types.ts";

/** True for real, finite numbers (rejects NaN, ±Infinity, non-numbers). */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Finite and > 0, else null. */
export function positiveOrNull(value: unknown): number | null {
  return isFiniteNumber(value) && value > 0 ? value : null;
}

/** Finite and ≥ 0, else null. */
export function nonNegativeOrNull(value: unknown): number | null {
  return isFiniteNumber(value) && value >= 0 ? value : null;
}

/** Percent in [0, 100) — used for Balance Tolerance %. */
export function isPercentBelowHundred(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value < PERCENT;
}

/**
 * Expected NPT % (rule Q4): 0 ≤ NPT ≤ MAX_EXPECTED_NPT_PCT. The one range used
 * by the settings inputs, the engine (F29) and the optimizer.
 */
export function isValidNptPct(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= MAX_EXPECTED_NPT_PCT;
}

/** NPT as a fraction for the optimizer; an out-of-range value counts as the default. */
export function nptFraction(value: unknown): number {
  return (isValidNptPct(value) ? value : DEFAULT_EXPECTED_NPT_PCT) / PERCENT;
}

/** Percent in (0, 100] — used for Target Efficiency %. */
export function isPositivePercentUpToHundred(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0 && value <= PERCENT;
}

/**
 * Combined minute rule (mandatory business rule, 2026-11-28):
 *   Assigned Minutes + Support Minutes ≤ Available Minutes, Available > 0.
 * Each part is also checked on its own. Values are only READ — never clamped
 * or corrected. Comparisons use EPSILON so float noise (40.4 + 19.6) is not
 * reported as an excess.
 */
export function checkWorkstationMinutes(
  availableMinutes: number,
  assignedMinutes: number,
  supportMinutes: number,
): MinuteCheck {
  const reasons: MinuteViolationReason[] = [];
  const available = positiveOrNull(availableMinutes);
  const assigned = nonNegativeOrNull(assignedMinutes);
  const support = nonNegativeOrNull(supportMinutes) ?? 0;

  if (available === null) reasons.push("NO_AVAILABLE_MINUTES");
  if (assigned === null) reasons.push("INVALID_ASSIGNED_MINUTES");

  const av = available ?? 0;
  const asg = assigned ?? 0;
  const total = asg + support;

  if (available !== null) {
    if (asg > av + EPSILON) reasons.push("ASSIGNED_EXCEEDS_AVAILABLE");
    if (support > av + EPSILON) reasons.push("SUPPORT_EXCEEDS_AVAILABLE");
    if (total > av + EPSILON) reasons.push("COMBINED_EXCEEDS_AVAILABLE");
  }

  const rawExcess = total - av;
  const excessMinutes = rawExcess > EPSILON ? rawExcess : 0;
  const rawIdle = av - total;
  const valid = reasons.length === 0;
  return {
    valid,
    reasons,
    totalMinutes: total,
    excessMinutes,
    idleMinutes: valid && rawIdle > EPSILON ? rawIdle : 0,
  };
}

/** Normalises an operator value; empty / "null" → null. */
export function normalizeOperator(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  const trimmed = String(value).trim();
  return EMPTY_OPERATOR_VALUES.has(trimmed.toLowerCase()) ? null : trimmed;
}

/** Normalises a machine type for case-insensitive comparison. */
export function normalizeMcType(value: string | null | undefined): string {
  return (value ?? "").trim().toUpperCase();
}

/** Collects warnings in insertion order. */
export class WarningCollector {
  readonly items: EngineWarning[] = [];

  add(
    code: WarningCode,
    severity: WarningSeverity,
    message: string,
    context: { seq?: number; wsNo?: number; operatorId?: string; excessMinutes?: number; mcType?: string } = {},
  ): void {
    this.items.push({ code, severity, message, ...context });
  }
}
