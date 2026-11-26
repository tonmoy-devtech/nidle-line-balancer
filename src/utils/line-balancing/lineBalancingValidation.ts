// ─── Input validation helpers ───────────────────────────────────────────────
// Pure helpers that turn untrusted user / API values into either a usable
// number or `null`. They never throw and never round.

import { EMPTY_OPERATOR_VALUES, EPSILON, PERCENT } from "./lineBalancingConstants.ts";
import type { EngineWarning, WarningCode, WarningSeverity } from "../../types/pre-production/lineBalancing.types.ts";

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

/** Percent in [0, 100) — used for Balance Tolerance % and Expected NPT %. */
export function isPercentBelowHundred(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value < PERCENT;
}

/** Percent in (0, 100] — used for Target Efficiency %. */
export function isPositivePercentUpToHundred(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0 && value <= PERCENT;
}

/** Floating-point equality within EPSILON. */
export function approxEqual(a: number, b: number): boolean {
  return Math.abs(a - b) <= EPSILON;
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
    context: { seq?: number; wsNo?: number; operatorId?: string } = {},
  ): void {
    this.items.push({ code, severity, message, ...context });
  }
}
