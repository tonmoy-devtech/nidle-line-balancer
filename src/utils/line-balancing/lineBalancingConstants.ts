// ─── Engine constants ───────────────────────────────────────────────────────
// Every number with business meaning lives here — no magic numbers in formulas.

import type { LayoutSettings, WarningCode } from "../../types/pre-production/lineBalancing.types.ts";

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

/**
 * PROVISIONAL: plausible band for a resolved performance ratio (F27). A value
 * outside it (history mean or machine skill) is clipped to the nearest bound
 * before it drives predicted rates, and a PERFORMANCE_CLIPPED note is raised.
 */
export const MIN_PERFORMANCE = 0.3;
export const MAX_PERFORMANCE = 1.3;

/**
 * PROVISIONAL: an IoT history record outside this band is a measurement error
 * (for example a missed or doubled cycle), not a real pace. It is dropped
 * before averaging, with an IOT_OUTLIER_DROPPED warning.
 */
export const IOT_OUTLIER_MIN_PERFORMANCE = 0.1;
export const IOT_OUTLIER_MAX_PERFORMANCE = 2;

/** Approved rule Q4 — default Expected NPT %. */
export const DEFAULT_EXPECTED_NPT_PCT = 0;

/**
 * Highest Expected NPT % accepted (rule Q4 as used in the UI). The UI, the
 * engine and the optimizer all use this one range: 0 ≤ NPT ≤ MAX_EXPECTED_NPT_PCT.
 */
export const MAX_EXPECTED_NPT_PCT = 10;

/**
 * Plausibility only (not validation): a valid Target efficiency below this is
 * shown with a non-blocking "unusually low" warning. Never changes a value,
 * a formula or what may be saved, run or approved.
 */
export const TARGET_EFFICIENCY_PLAUSIBLE_MIN_PCT = 40;

/**
 * Per-operation control-limit findings (workload above UCL / below LCL). They
 * describe balance, not a broken rule, so the UI lists them as "balance notes"
 * apart from real warnings. Their engine severity is unchanged.
 */
export const BALANCE_NOTE_CODES: ReadonlySet<WarningCode> = new Set<WarningCode>(["OVER_UCL", "UNDER_LCL"]);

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

/**
 * Part names that form the main assembly chain for precedence inference.
 * Every other part is a preparation (feeder) chain. An operation without a
 * part is treated as assembly. Compared case-insensitively.
 */
export const ASSEMBLY_PART_NAMES: ReadonlySet<string> = new Set(["ASSEMBLY", "BODY ASSEMBLY", "FINISHING"]);

/** Layout constraint limits (approved Phase 2 defaults; configurable per call). */
export interface ConstraintLimits {
  /** Max distinct operations (assigned + support) on one workstation. */
  maxOperationsPerWorkstation: number;
  /** Max distinct parts handled on one workstation. */
  maxPartsPerWorkstation: number;
  /** Minimum operator machine-type performance (0.70 = 70 % of standard). */
  minSkillPerformance: number;
  /**
   * A machine station whose operator has NO skill record for that machine:
   * false = an error (MISSING_SKILL_DATA, error), true = allowed (info only).
   * The same rule for manual layouts and AI Suggest (utils/skillRule.ts).
   */
  allowMissingSkill: boolean;
}

export const DEFAULT_CONSTRAINT_LIMITS: ConstraintLimits = {
  maxOperationsPerWorkstation: 3,
  maxPartsPerWorkstation: 2,
  minSkillPerformance: 0.7,
  allowMissingSkill: false,
};

/** Defaults matching v3 (`NewLineLayout.tsx`: allowPct 10, efficiency 85). */
export const DEFAULT_SETTINGS: LayoutSettings = {
  plannedMP: 0,
  balanceTolerancePct: 10,
  targetEfficiencyPct: 85,
  targetOutputPerHour: null,
  expectedNptPct: DEFAULT_EXPECTED_NPT_PCT,
  supportMode: "minutes",
};

/**
 * Version of the audited engine (formulas F1–F29, rules Q1–Q4, the minute
 * rule, Phase 2 constraints). Stored with every approval so a later engine
 * change is visible. Bump it whenever a formula, rule or constraint changes.
 */
export const ENGINE_VERSION = "1.1.0";
// 1.0.1: PRECEDENCE_VIOLATION checks every WS of a predecessor (support / split), not only its first
// 1.1.0: performance clipped to MIN/MAX_PERFORMANCE, IoT outliers dropped, efficiency > 100 % warned,
//        missing skill record is one rule for manual and AI layouts, NPT range 0–10 % everywhere,
//        Layout MP above Planned MP warned, headcount (people) reported beside positions
