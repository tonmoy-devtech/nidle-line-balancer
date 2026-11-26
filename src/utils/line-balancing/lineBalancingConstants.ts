// ─── Engine constants ───────────────────────────────────────────────────────
// Every number with business meaning lives here — no magic numbers in formulas.

import type { LayoutSettings } from "../../types/pre-production/lineBalancing.types.ts";

/** Minutes in one hour — one operator position provides this many minutes. */
export const MINUTES_PER_HOUR = 60;

/** Default available minutes per WS (v3 `createWS` / `makeWS` default). */
export const DEFAULT_AVAILABLE_MINUTES = 60;

/** Conversion between percent inputs and fractions. */
export const PERCENT = 100;

/** Approved rule Q3 — minimum valid IoT samples to trust operator × operation history. */
export const MIN_PERFORMANCE_SAMPLES = 30;

/** Standard performance (100 %) — last fallback when no data exists. */
export const STANDARD_PERFORMANCE = 1;

/** Approved rule Q4 — default Expected NPT %. */
export const DEFAULT_EXPECTED_NPT_PCT = 0;

/** Tolerance for floating-point comparisons (never used to round results). */
export const EPSILON = 1e-9;

/** Operator values that v3 uses to mean "no operator". */
export const EMPTY_OPERATOR_VALUES: ReadonlySet<string> = new Set(["", "null", "undefined"]);

/**
 * Machine types that may join any workstation (ported verbatim from v3
 * `newLineLayoutUtils.ts` FREE_TYPES). Not used by Phase 1 formulas; kept
 * here so Phase 2 constraints use the same list.
 */
export const FREE_TYPES: ReadonlySet<string> = new Set([
  "MAN",
  "MANUAL",
  "HAND",
  "QUALITY",
  "QC",
  "IRON",
  "PRESS",
  "PACKING",
  "HND",
  "QUALITY CONTROL",
  "HELPER",
  "TRIM",
  "TABLE",
  "CHECK",
]);

/** Defaults matching v3 (`NewLineLayout.tsx`: allowPct 10, efficiency 85). */
export const DEFAULT_SETTINGS: LayoutSettings = {
  plannedMP: 0,
  balanceTolerancePct: 10,
  targetEfficiencyPct: 85,
  targetOutputPerHour: null,
  expectedNptPct: DEFAULT_EXPECTED_NPT_PCT,
  supportMode: "minutes",
};
